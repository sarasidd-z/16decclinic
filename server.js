const fs = require("node:fs");
const path = require("node:path");

const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const express = require("express");

const app = express();
const port = process.env.PORT || 3000;

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: false, limit: "10kb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/booking", require("./routes/booking"));
app.use("/", require("./routes/bookingSuccess")());

app.get("/", (req, res) => {
  res.render("index", {
    clinicName: "Lakeside Medical Clinic",
    area: "JLT, Dubai",
    isBooking: false,
  });
});

app.listen(port, () => {
  console.log(`Lakeside Medical Clinic website is running at http://localhost:${port}`);
});
