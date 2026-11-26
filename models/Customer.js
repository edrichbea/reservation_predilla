import { DataTypes } from "sequelize";
import { sequelize } from "./db.js";

export const Customer = sequelize.define(
  "Customer",
  {
    name: { type: DataTypes.STRING, allowNull: false },
    phone: { type: DataTypes.STRING, allowNull: false },
    email: { type: DataTypes.STRING },
  },
  { tableName: "customers" }
);