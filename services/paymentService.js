const appointmentService = require("./appointmentService");

function applyCheckoutSession(booking, session) {
  const paymentIsVerified = Boolean(
    session
      && session.id === booking.stripeSessionId
      && session.payment_status === "paid"
      && session.mode === "payment"
      && session.currency === "aed"
      && session.amount_total === 10000
      && session.metadata
      && session.metadata.appointmentId === String(booking.id),
  );

  if (!paymentIsVerified) {
    return { paymentState: "pending", booking };
  }

  const updatedBooking = appointmentService.updateStatus(booking.id, "Booked");
  if (!updatedBooking) {
    throw new Error(`Could not mark paid appointment ${booking.id} as Booked.`);
  }

  return { paymentState: "paid", booking: updatedBooking };
}

module.exports = { applyCheckoutSession };
