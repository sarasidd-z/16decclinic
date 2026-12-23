const express = require("express");
const Stripe = require("stripe");
const appointmentService = require("../services/appointmentService");
const paymentService = require("../services/paymentService");

const clinicName = "Lakeside Medical Clinic";
const area = "JLT, Dubai";

function renderResult(res, { booking = null, paymentState = "pending", paymentMessage, status = 200 }) {
  return res.status(status).render("booking-success", {
    clinicName,
    area,
    isBooking: true,
    booking,
    paymentState,
    paymentMessage,
  });
}

function createBookingSuccessRouter({ createStripeClient = (secretKey) => new Stripe(secretKey) } = {}) {
  const router = express.Router();

  router.get("/booking-success", async (req, res) => {
    const sessionId = typeof req.query.session_id === "string" ? req.query.session_id : "";
    if (!sessionId) {
      return renderResult(res, {
        paymentMessage: "No Checkout Session was provided, so payment could not be verified.",
        status: 400,
      });
    }

    const booking = appointmentService.getBookingByStripeSessionId(sessionId);
    if (!booking) {
      return renderResult(res, {
        paymentMessage: "We could not find a booking for this Checkout Session. Payment was not confirmed.",
        status: 404,
      });
    }

    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey || !secretKey.startsWith("sk_test_")) {
      return renderResult(res, {
        booking,
        paymentMessage: "We could not verify the payment with Stripe. The appointment remains Pending.",
      });
    }

    let session;
    try {
      const stripe = createStripeClient(secretKey);
      session = await stripe.checkout.sessions.retrieve(booking.stripeSessionId);
    } catch (error) {
      console.error("Stripe Checkout Session retrieval failed.", {
        type: error && error.type,
        code: error && error.code,
        requestId: error && error.requestId,
      });
      return renderResult(res, {
        booking,
        paymentMessage: "We could not verify the payment with Stripe right now. The appointment status has not been changed.",
      });
    }

    const result = paymentService.applyCheckoutSession(booking, session);
    if (result.paymentState !== "paid") {
      return renderResult(res, {
        booking: result.booking,
        paymentMessage: "Payment was not completed or could not be verified. The appointment remains Pending.",
      });
    }

    return renderResult(res, {
      booking: result.booking,
      paymentState: "paid",
      paymentMessage: "Your deposit payment was received and your appointment is confirmed.",
    });
  });

  return router;
}

module.exports = createBookingSuccessRouter;
