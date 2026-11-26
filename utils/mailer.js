import "dotenv/config";
import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
});

// Never throws: if email fails, the booking itself still works.
export const sendEmail = async (to, subject, text) => {
  if (!to) return false;

  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.log("Email skipped: EMAIL_USER or EMAIL_PASS is missing in .env");
    return false;
  }

  try {
    await transporter.sendMail({
      from: `"ReserveEase" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      text,
    });
    console.log(`Email sent to ${to}`);
    return true;
  } catch (error) {
    console.error("Email failed:", error.message);
    return false;
  }
};