import { DataTypes } from "sequelize";
import { sequelize } from "./db.js";
import { Table } from "./Table.js";
import { Customer } from "./Customer.js";

// status: Pending | Confirmed | Seated | Completed | Cancelled | No-show
export const Reservation = sequelize.define(
  "Reservation",
  {
    reservationDate: { type: DataTypes.DATEONLY, allowNull: false },
    reservationTime: { type: DataTypes.TIME, allowNull: false },
    partySize: { type: DataTypes.INTEGER, allowNull: false },
    durationMinutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 90 },
    status: { type: DataTypes.STRING, allowNull: false, defaultValue: "Pending" },
    notes: { type: DataTypes.TEXT },
  },
  { tableName: "reservations" }
);

// Foreign keys: reservations.CustomerId and reservations.TableId
Customer.hasMany(Reservation);
Reservation.belongsTo(Customer);
Table.hasMany(Reservation);
Reservation.belongsTo(Table);