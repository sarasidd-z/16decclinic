const express = require("express");
const Stripe = require("stripe");
const appointmentService = require("../services/appointmentService");

const router = express.Router();

const clinicName = "Lakeside Medical Clinic";
const area = "JLT, Dubai";
const doctorsBySpecialty = {
  "General Physician": "Dr. Sara Ahmed",
  ENT: "Dr. Omar Khan",
  Dentist: "Dr. Lina Haddad",
  Cardiologist: "Dr. Raj Mehta",
};
const specialties = Object.keys(doctorsBySpecialty);
const slots = [];

for (let minutes = 9 * 60; minutes <= 20 * 60 + 30; minutes += 30) {
  const hours = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const value = `${String(hours).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const displayHour = hours % 12 || 12;
  slots.push({
    value,
    label: `${displayHour}:${String(minute).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`,
  });
}

const slotValues = new Set(slots.map((slot) => slot.value));

function todayInDubai() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function isValidCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function bookingValues(body = {}) {
  return {
    specialty: typeof body.specialty === "string" ? body.specialty : "",
    doctor: typeof body.doctor === "string" ? body.doctor : "",
    date: typeof body.date === "string" ? body.date : "",
    time: typeof body.time === "string" ? body.time : "",
    patientName: typeof body.patientName === "string" ? body.patientName.trim() : "",
    phone: typeof body.phone === "string" ? body.phone.trim() : "",
    email: typeof body.email === "string" ? body.email.trim() : "",
  };
}

function validateBooking(values) {
  const errors = {};

  if (!specialties.includes(values.specialty)) {
    errors.specialty = "Choose one of the listed specialties.";
  }
  if (doctorsBySpecialty[values.specialty] !== values.doctor) {
    errors.doctor = "Choose the doctor assigned to your selected specialty.";
  }
  if (!isValidCalendarDate(values.date)) {
    errors.date = "Enter a valid appointment date.";
  } else if (values.date < todayInDubai()) {
    errors.date = "Choose today or a future date.";
  } else if (new Date(`${values.date}T00:00:00Z`).getUTCDay() === 0) {
    errors.date = "The clinic is closed on Sundays. Choose another date.";
  }
  if (!slotValues.has(values.time)) {
    errors.time = "Choose a time between 9:00 am and 8:30 pm.";
  }
  if (values.patientName.length < 2 || values.patientName.length > 100) {
    errors.patientName = "Enter your name (2–100 characters).";
  }
  const digitsInPhone = values.phone.replace(/\D/g, "").length;
  if (!/^\+?[\d\s().-]{7,20}$/.test(values.phone) || digitsInPhone < 7 || digitsInPhone > 15) {
    errors.phone = "Enter a valid phone number, including country code if needed.";
  }
  if (values.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(values.email)) {
    errors.email = "Enter a valid email address.";
  }

  const fieldSteps = {
    specialty: 1,
    doctor: 2,
    date: 3,
    time: 3,
    patientName: 4,
    phone: 4,
    email: 4,
  };
  const activeStep = Object.keys(fieldSteps).find((field) => errors[field]);

  return {
    errors,
    activeStep: activeStep ? fieldSteps[activeStep] : 4,
  };
}

function renderBooking(res, { values, errors = {}, activeStep = 1, summary = false, status = 200 }) {
  return res.status(status).render("booking", {
    clinicName,
    area,
    isBooking: true,
    doctorsBySpecialty,
    specialties,
    slots,
    minDate: todayInDubai(),
    values,
    errors,
    activeStep,
    summary,
  });
}

function renderPaymentResult(res, booking, paymentState, paymentMessage) {
  return res.render("booking-success", {
    clinicName,
    area,
    isBooking: true,
    booking,
    paymentState,
    paymentMessage,
  });
}

function getBaseUrl() {
  if (!process.env.BASE_URL) return null;

  try {
    const baseUrl = new URL(process.env.BASE_URL);
    if (!["http:", "https:"].includes(baseUrl.protocol)
      || baseUrl.pathname !== "/"
      || baseUrl.search
      || baseUrl.hash
      || baseUrl.username
      || baseUrl.password) {
      return null;
    }
    return baseUrl.origin;
  } catch {
    return null;
  }
}

router.get("/", (req, res) => {
  renderBooking(res, { values: bookingValues() });
});

router.post("/", (req, res) => {
  const values = bookingValues(req.body);
  const { errors, activeStep } = validateBooking(values);
  if (Object.keys(errors).length > 0) {
    return renderBooking(res, { values, errors, activeStep, status: 400 });
  }

  return renderBooking(res, { values, summary: true });
});

router.post("/confirm", async (req, res) => {
  const values = bookingValues(req.body);
  const { errors, activeStep } = validateBooking(values);
  if (Object.keys(errors).length > 0) {
    return renderBooking(res, { values, errors, activeStep, status: 400 });
  }

  const booking = appointmentService.createBooking({
    specialty: values.specialty,
    doctor: values.doctor,
    appointmentDateTime: `${values.date}T${values.time}:00+04:00`,
    patientName: values.patientName,
    patientPhone: values.phone,
    patientEmail: values.email,
    status: "Pending",
  });

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || !secretKey.startsWith("sk_test_")) {
    return renderPaymentResult(
      res,
      booking,
      "error",
      "Stripe test checkout is unavailable because STRIPE_SECRET_KEY is not configured with a test key. This appointment is saved as Pending; no checkout was created.",
    );
  }

  const baseUrl = getBaseUrl();
  if (!baseUrl) {
    return renderPaymentResult(
      res,
      booking,
      "error",
      "Checkout is unavailable because BASE_URL is missing or invalid. This appointment is saved as Pending; no checkout was created.",
    );
  }

  const stripe = new Stripe(secretKey);
  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: String(booking.id),
      customer_email: booking.patientEmail,
      metadata: { appointmentId: String(booking.id) },
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "aed",
          unit_amount: 10000,
          product_data: {
            name: "Refundable consultation deposit",
            description: "AED 100 refundable deposit for your clinic consultation.",
          },
        },
      }],
      success_url: `${baseUrl}/booking-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/booking`,
    });
  } catch (error) {
    console.error("Stripe Checkout Session creation failed.", {
      type: error && error.type,
      code: error && error.code,
      requestId: error && error.requestId,
    });
    return renderPaymentResult(
      res,
      booking,
      "error",
      "We could not start Stripe Checkout. This appointment remains Pending; please try again later or contact the clinic.",
    );
  }

  if (!session.id || !session.url) {
    console.error("Stripe Checkout did not return a session id and redirect URL.");
    return renderPaymentResult(
      res,
      booking,
      "error",
      "Stripe did not return a usable checkout link. This appointment remains Pending; please contact the clinic.",
    );
  }

  const updatedBooking = appointmentService.updateStripeSessionId(booking.id, session.id);
  if (!updatedBooking) {
    throw new Error(`Could not save Stripe Checkout Session for appointment ${booking.id}.`);
  }

  return res.redirect(303, session.url);
});

module.exports = router;
