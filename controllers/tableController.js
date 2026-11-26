import { Table } from "../models/Table.js";

// GET /tables
export const index = async (req, res) => {
  try {
    const rows = await Table.findAll({ order: [["tableNumber", "ASC"]] });
    const tables = rows.map((t) => ({
      id: t.id,
      tableNumber: t.tableNumber,
      capacity: t.capacity,
      status: t.status,
      outOfService: t.status === "out_of_service",
    }));
    res.render("tables/index", { title: "Tables", tables, error: req.query.error || null });
  } catch (error) {
    console.error(error);
    res.status(500).send("Error loading tables");
  }
};

// POST /tables
export const store = async (req, res) => {
  try {
    const { tableNumber, capacity } = req.body;
    const size = parseInt(capacity, 10);
    if (!tableNumber || !size || size < 1) {
      return res.redirect("/tables?error=Enter+a+table+number+and+a+capacity+of+at+least+1");
    }
    await Table.create({ tableNumber, capacity: size });
    res.redirect("/tables");
  } catch (error) {
    console.error(error);
    res.redirect("/tables?error=That+table+number+already+exists");
  }
};

// POST /tables/:id/service  (toggle out of service)
export const toggleService = async (req, res) => {
  try {
    const table = await Table.findByPk(req.params.id);
    if (!table) return res.status(404).send("Table not found");
    table.status = table.status === "out_of_service" ? "available" : "out_of_service";
    await table.save();
    res.redirect("/tables");
  } catch (error) {
    console.error(error);
    res.status(500).send("Error updating table");
  }
};