import Booking from "../models/Booking.js";
import {
  buildNotification,
  sendPushToOwner,
} from "../services/pushService.js";

export const updateBookingStatuses = async () => {
  const now = new Date();

  const toComplete = await Booking.find({
    status: { $in: ["Upcoming", "Active"] },
    endTime: { $lt: now },
  }).select("_id userId bookingId");

  const toActivate = await Booking.find({
    status: "Upcoming",
    startTime: { $lte: now },
    endTime: { $gte: now },
  }).select("_id userId bookingId");

  let completed = 0;
  let activated = 0;

  if (toComplete.length) {
    const result = await Booking.updateMany(
      { _id: { $in: toComplete.map((b) => b._id) } },
      { $set: { status: "Completed" } }
    );
    completed = result.modifiedCount;

    for (const booking of toComplete) {
      void sendPushToOwner({
        role: "user",
        ownerId: booking.userId,
        payload: buildNotification({
          title: "Session completed",
          body: `${booking.bookingId} has finished`,
          url: "/book/station",
          tag: `booking-completed-${booking.bookingId}`,
          data: { bookingId: booking.bookingId },
        }),
      });
    }
  }

  if (toActivate.length) {
    const result = await Booking.updateMany(
      { _id: { $in: toActivate.map((b) => b._id) } },
      { $set: { status: "Active" } }
    );
    activated = result.modifiedCount;

    for (const booking of toActivate) {
      void sendPushToOwner({
        role: "user",
        ownerId: booking.userId,
        payload: buildNotification({
          title: "Charging session started",
          body: `${booking.bookingId} is now active`,
          url: "/book/station",
          tag: `booking-active-${booking.bookingId}`,
          data: { bookingId: booking.bookingId },
        }),
      });
    }
  }

  return { completed, activated };
};

export const startBookingStatusJob = (intervalMs = 60 * 1000) => {
  const run = async () => {
    try {
      const result = await updateBookingStatuses();
      if (result.completed > 0 || result.activated > 0) {
        console.log(
          `Booking statuses updated: ${result.activated} activated, ${result.completed} completed`
        );
      }
    } catch (error) {
      console.error("Booking status job error:", error.message);
    }
  };

  run();
  const interval = setInterval(run, intervalMs);

  return () => clearInterval(interval);
};
