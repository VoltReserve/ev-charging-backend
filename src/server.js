import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import connectDB from "./config/db.js";
import { startBookingStatusJob } from "./jobs/bookingStatusJob.js";
import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import stationRoutes from "./routes/stationRoutes.js";
import chargerRoutes from "./routes/chargerRoutes.js";
import bookingRoutes from "./routes/bookingRoutes.js";
import pushRoutes from "./routes/pushRoutes.js";
import { isPushConfigured } from "./services/pushService.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("EV Charging API is running");
});

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/stations", stationRoutes);
app.use("/api/chargers", chargerRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/push", pushRoutes);

const startServer = async () => {
  await connectDB();
  startBookingStatusJob();

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
    if (process.env.API_URL) {
      console.log(`Public URL: ${process.env.API_URL}`);
    }
    console.log(
      isPushConfigured()
        ? "Web Push: configured"
        : "Web Push: disabled (set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY)"
    );
  });
};

startServer();
