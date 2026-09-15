export const ALLOWED_COLLECTIONS = [
  "users",
  "stations",
  "chargers",
  "bookings",
  "admins",
];

export const ALLOWED_OPERATIONS = ["find", "aggregate", "countDocuments"];

export const DATABASE_SCHEMA = `
Collections and fields for VoltReserve EV Charging system:

1) users
- _id: ObjectId
- fullName: String
- mobile: String (unique)
- carModel: String
- registrationNumber: String (unique)
- isVerified: Boolean
- createdAt, updatedAt: Date

2) stations
- _id: ObjectId
- stationName: String
- status: "Active" | "Inactive"
- createdAt, updatedAt: Date

3) chargers
- _id: ObjectId
- stationId: ObjectId (ref stations)
- chargerCode: String
- chargerType: "AC" | "DC"
- powerRating: String (e.g. "60kW")
- slotDuration: Number (minutes)
- status: "Available" | "Busy" | "Maintenance" | "Not Working"
- createdAt, updatedAt: Date

4) bookings
- _id: ObjectId
- bookingId: String (e.g. EVB1001)
- userId: ObjectId (ref users)
- stationId: ObjectId (ref stations)
- chargerId: ObjectId (ref chargers)
- bookingDate: Date
- startTime: Date
- endTime: Date
- totalMinutes: Number
- status: "Upcoming" | "Active" | "Completed" | "Cancelled"
- createdAt, updatedAt: Date

5) admins
- _id: ObjectId
- name: String
- email: String
- role: String (usually "admin")
- createdAt, updatedAt: Date
- NEVER request or return password field

Notes:
- There is NO revenue/price field yet. If asked about revenue, reply that pricing is not in the database (chat mode).
- Prefer aggregate for counts, grouping, and joins ($lookup).
- For booking DETAILS/LISTS, always use aggregate with $lookup to users/stations/chargers and project friendly fields:
  bookingId, user (fullName), mobile, station (stationName), charger (chargerCode), chargerType, bookingDate, startTime, endTime, totalMinutes, status.
- For charger DETAILS/LISTS, $lookup stations and project chargerCode, chargerType, powerRating, status, station name.
- Never return raw password. Never invent numbers — only plan queries; the server runs them.
- Use ISO date strings for dates in filters.
- Today means the current calendar day in server time.
- Limit find/aggregate results to a reasonable number (max 50).
`;