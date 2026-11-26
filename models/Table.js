import { DataTypes } from "sequelize";
import { sequelize } from "./db.js";

// status: available | occupied | out_of_service
export const Table = sequelize.define(
  "Table",
  {
    tableNumber: { type: DataTypes.STRING, allowNull: false, unique: true },
    capacity: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.STRING, allowNull: false, defaultValue: "available" },
  },
  { tableName: "tables" }
);