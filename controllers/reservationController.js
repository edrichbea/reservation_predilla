import { Op } from "sequelize";
import { Reservation } from "../models/Reservation.js";
import { Table } from "../models/Table.js";
import { Customer } from "../models/Customer.js";
import { sendEmail } from "../utils/mailer.js";

const ACTIVE = ["Pending", "Confirmed", "Seated"];
const STATUSES = ["Pending", "Confirmed", "Seated", "Completed", "Cancelled", "No-show"];

// Which statuses a reservation can move to from its current status
const NEXT = {
  Pending: ["Confirmed", "Cancelled"],
  Confirmed: ["Seated", "No-show", "Cancelled"],
  Seated: ["Completed"],
  Completed: [],
  Cancelled: [],
  "No-show": [],
};

const BADGE = {
  Pending: "bg-amber-100 text-amber-800",
  Confirmed: "bg-sky-100 text-sky-800",
  Seated: "bg-emerald-100 text-emerald-800",
  Completed: "bg-stone-200 text-stone-700",
  Cancelled: "bg-rose-100 text-rose-800",
  "No-show": "bg-rose-100 text-rose-800",
};

const todayString = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
const to12Hour = (t) => {
  const [h, m] = t.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${ampm}`;
};
const toMinutes = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

// Opening hours (24-hour format) and how long each booking holds a table
const OPEN_TIME = "10:00";
const CLOSE_TIME = "22:00";
const STAY_MINUTES = 90;

const fromMinutes = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const hoursText = () => `${to12Hour(OPEN_TIME)} to ${to12Hour(CLOSE_TIME)}`;
const lastBookingText = () => to12Hour(fromMinutes(toMinutes(CLOSE_TIME) - STAY_MINUTES));

// Smallest free table that fits the party, or null if none.
// ignoreId: a reservation to skip (used when editing it)
// preferTableId: try this table first (so an edit keeps the same table if possible)
async function findFreeTable(date, time, partySize, duration, ignoreId = null, preferTableId = null) {
  const tables = await Table.findAll({
    where: { capacity: { [Op.gte]: partySize }, status: { [Op.ne]: "out_of_service" } },
    order: [["capacity", "ASC"]],
  });
  if (preferTableId) {
    tables.sort((a, b) => (a.id === preferTableId ? -1 : b.id === preferTableId ? 1 : 0));
  }

  const start = toMinutes(time);
  const end = start + duration;

  for (const table of tables) {
    const where = { TableId: table.id, reservationDate: date, status: { [Op.in]: ACTIVE } };
    if (ignoreId) where.id = { [Op.ne]: ignoreId };

    const booked = await Reservation.findAll({ where });
    const clash = booked.some((r) => {
      const s = toMinutes(r.reservationTime);
      return start < s + r.durationMinutes && s < end;
    });
    if (!clash) return table;
  }
  return null;
}

// GET /reservations?date=YYYY-MM-DD&q=name
export const index = async (req, res) => {
  try {
    const date = req.query.date || "";
    const q = (req.query.q || "").trim().toLowerCase();

    // No date chosen: show every reservation from today onward
    const where = date
      ? { reservationDate: date }
      : { reservationDate: { [Op.gte]: todayString() } };

    const rows = await Reservation.findAll({
      where,
      include: [Customer, Table],
      order: [
        ["reservationDate", "ASC"],
        ["reservationTime", "ASC"],
      ],
    });

    let reservations = rows.map((r) => ({
      id: r.id,
      date: r.reservationDate,
      time: to12Hour(r.reservationTime),
      name: r.Customer.name,
      phone: r.Customer.phone,
      table: r.Table ? r.Table.tableNumber : "Unassigned",
      partySize: r.partySize,
      notes: r.notes,
      status: r.status,
      badge: BADGE[r.status],
            actions: NEXT[r.status],
      canEdit: ["Pending", "Confirmed"].includes(r.status),
    }));

    if (q) {
      reservations = reservations.filter(
        (r) => r.name.toLowerCase().includes(q) || r.phone.includes(q)
      );
    }

    const stats = STATUSES.map((s) => ({
      status: s,
      count: rows.filter((r) => r.status === s).length,
    }));

    res.render("reservations/index", {
      title: "Reservations",
      date,
      q: req.query.q || "",
      reservations,
      stats,
      guests: rows
        .filter((r) => ACTIVE.includes(r.status))
        .reduce((sum, r) => sum + r.partySize, 0),
      message: req.query.msg || null,
    });
  } catch (error) {
    console.error(error);
    res.status(500).send("Error loading reservations");
  }
};

// GET /reservations/new  (public booking form)
export const createForm = (req, res) => {
  res.render("reservations/create", {
    title: "Book a table",
    today: todayString(),
    hours: hoursText(),
    lastBooking: lastBookingText(),
    form: {},
    error: null,
  });
};
// POST /reservations
export const store = async (req, res) => {
  const { name, phone, email, reservationDate, reservationTime, partySize, notes } = req.body;
  const form = { name, phone, email, reservationDate, reservationTime, partySize, notes };
  const fail = (error) =>
    res.status(400).render("reservations/create", {
      title: "Book a table",
      today: todayString(),
      hours: hoursText(),
      lastBooking: lastBookingText(),
      form,
      error,
    });

  try {
    const size = parseInt(partySize, 10);

    if (!name || !phone || !reservationDate || !reservationTime || !size) {
      return fail("Please fill in your name, phone, date, time, and party size.");
    }
    if (size < 1 || size > 20) return fail("Party size must be between 1 and 20.");
    if (reservationDate < todayString()) return fail("Choose today or a later date.");

    // Must be inside opening hours, and finish before closing
    const startMin = toMinutes(reservationTime);
    if (startMin < toMinutes(OPEN_TIME) || startMin + STAY_MINUTES > toMinutes(CLOSE_TIME)) {
      return fail(`Please choose a time between ${to12Hour(OPEN_TIME)} and ${lastBookingText()}.`);
    }

    // Today: the time must not have passed already
    if (reservationDate === todayString()) {
      const now = new Date();
      if (startMin <= now.getHours() * 60 + now.getMinutes()) {
        return fail("That time has already passed today. Please choose a later time.");
      }
    }

    const table = await findFreeTable(reservationDate, reservationTime, size, STAY_MINUTES);
    if (!table) {
      return fail("No table is free at that time for your party size. Try another time.");
    }

    // Reuse the customer if the same phone number already exists
    const [customer] = await Customer.findOrCreate({
      where: { phone },
      defaults: { name, email },
    });

            // Keep the newest name and email if this phone number booked before
    let changed = false;
    if (name && customer.name !== name) {
      customer.name = name;
      changed = true;
    }
    if (email && customer.email !== email) {
      customer.email = email;
      changed = true;
    }
    if (changed) await customer.save();

    const reservation = await Reservation.create({
      reservationDate,
      reservationTime,
      partySize: size,
      durationMinutes: STAY_MINUTES,
      notes,
      status: "Pending",
      CustomerId: customer.id,
      TableId: table.id,
    });

        emailBooking(customer, reservation, table.tableNumber, "Pending");
    res.render("reservations/success", {
      title: "Reservation received",
      reservationId: reservation.id,
      name,
      reservationDate,
      reservationTime: to12Hour(reservationTime),
      partySize: size,
      table: table.tableNumber,
    });
  } catch (error) {
    console.error(error);
    res.status(500).send("Error creating reservation");
  }
};

// POST /reservations/:id/status   (body: status)
export const updateStatus = async (req, res) => {
  try {
    const reservation = await Reservation.findByPk(req.params.id);
    if (!reservation) return res.status(404).send("Reservation not found");

    const { status } = req.body;
    if (!NEXT[reservation.status].includes(status)) {
      return res.status(400).send("That status change is not allowed.");
    }

    reservation.status = status;
    await reservation.save();

    // Keep the table in sync (the POS module can read tables.status = "occupied")
    if (reservation.TableId) {
      if (status === "Seated") {
        await Table.update({ status: "occupied" }, { where: { id: reservation.TableId } });
      } else if (["Completed", "Cancelled", "No-show"].includes(status)) {
        await Table.update(
          { status: "available" },
          { where: { id: reservation.TableId, status: "occupied" } }
        );
      }
    }

    const full = await Reservation.findByPk(reservation.id, { include: [Customer, Table] });
    emailBooking(full.Customer, full, full.Table ? full.Table.tableNumber : null, status);

        res.redirect(`/reservations?msg=Status+updated+to+${encodeURIComponent(status)}`);
  } catch (error) {
    console.error(error);
    res.status(500).send("Error updating reservation");
  }
};

const STATUS_MESSAGE = {
  Pending: "Your booking was received. Please wait for our staff to confirm it.",
  Confirmed: "Your reservation is confirmed. We look forward to seeing you!",
  Seated: "You have been seated. Enjoy your meal!",
  Completed: "This reservation is completed. Thank you for dining with us.",
  Cancelled: "This reservation was cancelled.",
  "No-show": "This reservation was marked as a no-show.",
};

// GET /reservations/check?code=12&phone=09171234567  (public)
export const checkStatus = async (req, res) => {
  const code = (req.query.code || "").trim();
  const phone = (req.query.phone || "").trim();
  const view = {
    title: "Check my reservation",
    code,
    phone,
    searched: false,
    result: null,
    notice: req.query.notice || null,
  };

  if (!code && !phone) return res.render("reservations/check", view);

  try {
    view.searched = true;
    const r = await Reservation.findByPk(parseInt(code, 10) || 0, {
      include: [Customer, Table],
    });

    if (r && r.Customer && r.Customer.phone === phone) {
      view.result = {
        id: r.id,
        name: r.Customer.name,
        date: r.reservationDate,
        time: to12Hour(r.reservationTime),
        partySize: r.partySize,
        table: r.Table ? r.Table.tableNumber : "Unassigned",
        status: r.status,
        badge: BADGE[r.status],
        message: STATUS_MESSAGE[r.status],
        canCancel: ["Pending", "Confirmed"].includes(r.status),
      };
    }
    res.render("reservations/check", view);
  } catch (error) {
    console.error(error);
    res.status(500).send("Error checking reservation");
  }
};

// GET /reservations/reports  (admin only)
export const reports = async (req, res) => {
  try {
    const rows = await Reservation.findAll({
      order: [
        ["reservationDate", "ASC"],
        ["reservationTime", "ASC"],
      ],
    });

    const total = rows.length;
    const countOf = (s) => rows.filter((r) => r.status === s).length;

    // Bookings by status
    const byStatus = STATUSES.map((s) => ({
      status: s,
      count: countOf(s),
      badge: BADGE[s],
    }));

    // Bookings per day (latest 14 days that have bookings)
    const dayMap = {};
    rows.forEach((r) => {
      dayMap[r.reservationDate] = (dayMap[r.reservationDate] || 0) + 1;
    });
    const dayList = Object.keys(dayMap)
      .sort()
      .slice(-14)
      .map((d) => ({ date: d, count: dayMap[d] }));
    const maxDay = Math.max(1, ...dayList.map((d) => d.count));
    const perDay = dayList.map((d) => ({ ...d, width: Math.round((d.count / maxDay) * 100) }));

    // Peak hours (top 5 busiest hours)
    const hourMap = {};
    rows.forEach((r) => {
      const h = parseInt(r.reservationTime.split(":")[0], 10);
      hourMap[h] = (hourMap[h] || 0) + 1;
    });
    const hourList = Object.keys(hourMap)
      .map((h) => ({ h: Number(h), hour: to12Hour(`${h}:00`), count: hourMap[h] }))
      .sort((a, b) => b.count - a.count || a.h - b.h)
      .slice(0, 5);
    const maxHour = Math.max(1, ...hourList.map((h) => h.count));
    const peakHours = hourList.map((h) => ({ ...h, width: Math.round((h.count / maxHour) * 100) }));

    const cancelled = countOf("Cancelled");
    const noShow = countOf("No-show");

    res.render("reservations/reports", {
      title: "Reports",
      total,
      cancelled,
      noShow,
      cancelRate: total ? Math.round((cancelled / total) * 100) : 0,
      noShowRate: total ? Math.round((noShow / total) * 100) : 0,
      guestsServed: rows
        .filter((r) => r.status === "Completed")
        .reduce((sum, r) => sum + r.partySize, 0),
      byStatus,
      perDay,
      peakHours,
    });
  } catch (error) {
    console.error(error);
    res.status(500).send("Error loading reports");
  }
};

// POST /reservations/cancel  (public: needs reference number + phone)
export const cancelOwn = async (req, res) => {
  try {
    const code = (req.body.code || "").trim();
    const phone = (req.body.phone || "").trim();
    const back = `/reservations/check?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`;

    const r = await Reservation.findByPk(parseInt(code, 10) || 0, { include: [Customer] });
    if (!r || !r.Customer || r.Customer.phone !== phone) return res.redirect(back);

    if (!["Pending", "Confirmed"].includes(r.status)) {
      return res.redirect(`${back}&notice=This+reservation+can+no+longer+be+cancelled`);
    }

    const before = r.status;
    r.status = "Cancelled";
    await r.save();

    // Email the customer
    emailBooking(r.Customer, r, null, "Cancelled");

    // Email the restaurant
    notifyRestaurant(
      `Customer cancelled booking #${r.id}`,
      `${r.Customer.name} (${r.Customer.phone}) cancelled their reservation.\n\n` +
        `Reference number: ${r.id}\n` +
        `Date and time: ${r.reservationDate} at ${to12Hour(r.reservationTime)}\n` +
        `Party size: ${r.partySize}\n` +
        `Previous status: ${before}\n\n- ReserveEase`
    );

    res.redirect(`${back}&notice=Your+reservation+was+cancelled`);
  } catch (error) {
    console.error(error);
    res.status(500).send("Error cancelling reservation");
  }
};

// Show the edit form with the booking's current values
const renderEdit = (res, r, form, error) =>
  res.render("reservations/edit", {
    title: "Edit booking",
    today: todayString(),
    hours: hoursText(),
    lastBooking: lastBookingText(),
    id: r.id,
    name: r.Customer.name,
    phone: r.Customer.phone,
    form,
    error,
  });

// GET /reservations/:id/edit  (staff/admin)
export const editForm = async (req, res) => {
  try {
    const r = await Reservation.findByPk(req.params.id, { include: [Customer] });
    if (!r) return res.status(404).send("Reservation not found");

    if (!["Pending", "Confirmed"].includes(r.status)) {
      return res.redirect("/reservations?msg=Only+Pending+or+Confirmed+bookings+can+be+edited");
    }

    renderEdit(res, r, {
      reservationDate: r.reservationDate,
      reservationTime: r.reservationTime.slice(0, 5),
      partySize: r.partySize,
      notes: r.notes,
    }, null);
  } catch (error) {
    console.error(error);
    res.status(500).send("Error loading booking");
  }
};

// POST /reservations/:id/edit  (staff/admin)
export const updateBooking = async (req, res) => {
  try {
    const r = await Reservation.findByPk(req.params.id, { include: [Customer] });
    if (!r) return res.status(404).send("Reservation not found");

    if (!["Pending", "Confirmed"].includes(r.status)) {
      return res.redirect("/reservations?msg=Only+Pending+or+Confirmed+bookings+can+be+edited");
    }

    const { reservationDate, reservationTime, partySize, notes } = req.body;
    const form = { reservationDate, reservationTime, partySize, notes };
    const fail = (error) => renderEdit(res, r, form, error);

    const size = parseInt(partySize, 10);
    if (!reservationDate || !reservationTime || !size) {
      return fail("Please fill in the date, time, and party size.");
    }
    if (size < 1 || size > 20) return fail("Party size must be between 1 and 20.");
    if (reservationDate < todayString()) return fail("Choose today or a later date.");

    const startMin = toMinutes(reservationTime);
    if (startMin < toMinutes(OPEN_TIME) || startMin + STAY_MINUTES > toMinutes(CLOSE_TIME)) {
      return fail(`Please choose a time between ${to12Hour(OPEN_TIME)} and ${lastBookingText()}.`);
    }

    // Only check "time already passed" if the date or time was changed
    const changedSlot =
      reservationDate !== r.reservationDate || reservationTime !== r.reservationTime.slice(0, 5);
    if (changedSlot && reservationDate === todayString()) {
      const now = new Date();
      if (startMin <= now.getHours() * 60 + now.getMinutes()) {
        return fail("That time has already passed today. Please choose a later time.");
      }
    }

    // Keep the same table if it still fits, otherwise pick another free one
    const table = await findFreeTable(reservationDate, reservationTime, size, STAY_MINUTES, r.id, r.TableId);
    if (!table) {
      return fail("No table is free at that time for that party size.");
    }

    r.reservationDate = reservationDate;
    r.reservationTime = reservationTime;
    r.partySize = size;
    r.durationMinutes = STAY_MINUTES;
    r.notes = notes;
    r.TableId = table.id;
    await r.save();

    res.redirect("/reservations?msg=Reservation+updated");
  } catch (error) {
    console.error(error);
    res.status(500).send("Error updating booking");
  }
};

// Sends a status email to the customer (only if they gave an email)
const emailBooking = (customer, r, tableNumber, status) => {
  if (!customer || !customer.email) return;

  const when = `${r.reservationDate} at ${to12Hour(r.reservationTime)}`;
  const details =
    `Reference number: ${r.id}\n` +
    `Date and time: ${when}\n` +
    `Party size: ${r.partySize}\n` +
    (tableNumber ? `Table: ${tableNumber}\n` : "");

  const messages = {
    Pending: {
      subject: `Reservation received (#${r.id})`,
      body: `Hi ${customer.name},\n\nWe received your booking. It is pending until our staff confirms it.\n\n${details}\nYou can check your status anytime using your reference number and phone number.\n\n- ReserveEase`,
    },
    Confirmed: {
      subject: `Reservation confirmed (#${r.id})`,
      body: `Hi ${customer.name},\n\nGood news! Your reservation is confirmed.\n\n${details}\nWe look forward to seeing you!\n\n- ReserveEase`,
    },
    Cancelled: {
      subject: `Reservation cancelled (#${r.id})`,
      body: `Hi ${customer.name},\n\nYour reservation was cancelled.\n\n${details}\nYou are welcome to book again anytime.\n\n- ReserveEase`,
    },
    "No-show": {
      subject: `Reservation marked as no-show (#${r.id})`,
      body: `Hi ${customer.name},\n\nWe did not see you at your reservation, so it was marked as a no-show.\n\n${details}\n- ReserveEase`,
    },
  };

  const m = messages[status];
  if (m) sendEmail(customer.email, m.subject, m.body);
};

// Tells the restaurant (not the customer) that something happened
const notifyRestaurant = (subject, text) => {
  const to = process.env.RESTAURANT_EMAIL || process.env.EMAIL_USER;
  sendEmail(to, subject, text);
};