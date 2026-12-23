const db = require("../data/db");

const createBookingStatement = db.prepare(`
  INSERT INTO appointments (
    specialty,
    doctor,
    appointmentDateTime,
    patientName,
    patientPhone,
    patientEmail,
    status
  ) VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const getBookingByIdStatement = db.prepare("SELECT * FROM appointments WHERE id = ?");
const getBookingByStripeSessionIdStatement = db.prepare("SELECT * FROM appointments WHERE stripeSessionId = ?");
const getBookingsByEmailStatement = db.prepare(`
  SELECT * FROM appointments
  WHERE lower(patientEmail) = lower(?)
  ORDER BY appointmentDateTime
`);
const getBookingsByDateStatement = db.prepare(`
  SELECT * FROM appointments
  WHERE substr(appointmentDateTime, 1, 10) = ?
  ORDER BY appointmentDateTime
`);
const updateStatusStatement = db.prepare("UPDATE appointments SET status = ? WHERE id = ?");
const updateStripeSessionIdStatement = db.prepare("UPDATE appointments SET stripeSessionId = ? WHERE id = ?");

function createBooking(booking) {
  const result = createBookingStatement.run(
    booking.specialty,
    booking.doctor,
    booking.appointmentDateTime,
    booking.patientName,
    booking.patientPhone,
    booking.patientEmail,
    booking.status || "Booked",
  );

  return getBookingByIdStatement.get(Number(result.lastInsertRowid));
}

function getBookingsByEmail(email) {
  return getBookingsByEmailStatement.all(email);
}

function getBookingsByDate(date) {
  return getBookingsByDateStatement.all(date);
}

function getBookingByStripeSessionId(stripeSessionId) {
  return getBookingByStripeSessionIdStatement.get(stripeSessionId) || null;
}

function updateStripeSessionId(id, stripeSessionId) {
  const result = updateStripeSessionIdStatement.run(stripeSessionId, id);
  return result.changes ? getBookingByIdStatement.get(id) : null;
}

function updateStatus(id, status) {
  const result = updateStatusStatement.run(status, id);
  return result.changes ? getBookingByIdStatement.get(id) : null;
}

module.exports = {
  createBooking,
  getBookingsByEmail,
  getBookingsByDate,
  getBookingByStripeSessionId,
  updateStripeSessionId,
  updateStatus,
};
