const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "lakeside-payment-tests-"));
process.env.DB_PATH = path.join(temporaryDirectory, "appointments.db");
process.env.STRIPE_SECRET_KEY = "sk_test_fake_node_test_only";

const express = require("express");
const db = require("../data/db");
const appointmentService = require("../services/appointmentService");
const createBookingSuccessRouter = require("../routes/bookingSuccess");

let testNumber = 0;

function createPendingBooking(stripeSessionId) {
  testNumber += 1;
  const booking = appointmentService.createBooking({
    specialty: "Dentist",
    doctor: "Dr. Lina Haddad",
    appointmentDateTime: "2026-12-24T10:00:00+04:00",
    patientName: `Test Patient ${testNumber}`,
    patientPhone: "+971 50 555 1234",
    patientEmail: `payment-test-${testNumber}@example.com`,
    status: "Pending",
  });

  return appointmentService.updateStripeSessionId(booking.id, stripeSessionId);
}

function createFakeStripe(sessions) {
  const retrievedSessionIds = [];
  return {
    client: {
      checkout: {
        sessions: {
          async retrieve(sessionId) {
            retrievedSessionIds.push(sessionId);
            return sessions[sessionId];
          },
        },
      },
    },
    retrievedSessionIds,
  };
}

function paidSession(booking, paymentStatus = "paid") {
  return {
    id: booking.stripeSessionId,
    payment_status: paymentStatus,
    mode: "payment",
    currency: "aed",
    amount_total: 10000,
    metadata: { appointmentId: String(booking.id) },
  };
}

async function withSuccessPage(fakeStripe, callback) {
  const app = express();
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "..", "views"));
  app.use("/", createBookingSuccessRouter({
    createStripeClient: () => fakeStripe,
  }));

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));

  try {
    return await callback(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("a paid Checkout Session changes the appointment to Booked", async () => {
  const booking = createPendingBooking("cs_test_paid");
  const fakeStripe = createFakeStripe({ cs_test_paid: paidSession(booking) });

  await withSuccessPage(fakeStripe.client, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/booking-success?session_id=cs_test_paid`);
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.match(html, /Appointment confirmed/);
  });

  assert.equal(appointmentService.getBookingByStripeSessionId("cs_test_paid").status, "Booked");
  assert.deepEqual(fakeStripe.retrievedSessionIds, ["cs_test_paid"]);
});

test("an unpaid Checkout Session leaves the appointment Pending", async () => {
  const booking = createPendingBooking("cs_test_unpaid");
  const fakeStripe = createFakeStripe({ cs_test_unpaid: paidSession(booking, "unpaid") });

  await withSuccessPage(fakeStripe.client, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/booking-success?session_id=cs_test_unpaid`);
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.match(html, /Payment not completed/);
  });

  assert.equal(appointmentService.getBookingByStripeSessionId("cs_test_unpaid").status, "Pending");
  assert.deepEqual(fakeStripe.retrievedSessionIds, ["cs_test_unpaid"]);
});

test("an unknown session id changes nothing and is not retrieved from Stripe", async () => {
  const booking = createPendingBooking("cs_test_known");
  const fakeStripe = createFakeStripe({});
  const countBefore = appointmentService.getBookingsByEmail(booking.patientEmail).length;

  await withSuccessPage(fakeStripe.client, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/booking-success?session_id=cs_test_unknown`);
    const html = await response.text();

    assert.equal(response.status, 404);
    assert.match(html, /could not find a booking for this Checkout Session/i);
  });

  assert.equal(appointmentService.getBookingByStripeSessionId("cs_test_known").status, "Pending");
  assert.equal(appointmentService.getBookingsByEmail(booking.patientEmail).length, countBefore);
  assert.deepEqual(fakeStripe.retrievedSessionIds, []);
});

test("loading the paid success page twice keeps one Booked appointment", async () => {
  const booking = createPendingBooking("cs_test_repeated");
  const fakeStripe = createFakeStripe({ cs_test_repeated: paidSession(booking) });

  await withSuccessPage(fakeStripe.client, async (baseUrl) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(`${baseUrl}/booking-success?session_id=cs_test_repeated`);
      const html = await response.text();

      assert.equal(response.status, 200);
      assert.match(html, /Appointment confirmed/);
    }
  });

  const savedBookings = appointmentService.getBookingsByEmail(booking.patientEmail);
  assert.equal(savedBookings.length, 1);
  assert.equal(savedBookings[0].status, "Booked");
  assert.deepEqual(fakeStripe.retrievedSessionIds, ["cs_test_repeated", "cs_test_repeated"]);
});

test.after(() => {
  db.close();
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});
