import mongoose from "mongoose";

const pushSubscriptionSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ["user", "admin"],
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    endpoint: {
      type: String,
      required: true,
      unique: true,
    },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userAgent: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

pushSubscriptionSchema.index({ role: 1, ownerId: 1 });

export default mongoose.model("PushSubscription", pushSubscriptionSchema);
