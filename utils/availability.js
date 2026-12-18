const { ACTIVE_BOOKING_STATUSES } = require("./constants");

const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const timeToMinutes = (hhmm) => {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return hours * 60 + minutes;
};

const minutesToTime = (totalMinutes) => {
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
};

const isValidIsoDate = (dateStr) => {
  if (!DATE_ISO_REGEX.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(dateStr);
};

/**
 * Computes day-level availability and individual slot occupancy for a branch on a date.
 */
const computeDateSlots = async ({ availability, bookingCollection, branchId, date, excludeBookingId = null }) => {
  if (Array.isArray(availability.holidays) && availability.holidays.includes(date)) {
    return { date, isOpen: false, reason: "Holiday", slots: [] };
  }

  const dayOfWeek = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  const daySchedule = availability.weeklySchedule.find((d) => d.day === dayOfWeek);

  if (!daySchedule || !daySchedule.isOpen) {
    return { date, isOpen: false, reason: "Closed", slots: [] };
  }

  const openMin = timeToMinutes(daySchedule.openTime);
  const closeMin = timeToMinutes(daySchedule.closeTime);
  const slotDuration = daySchedule.slotDurationMinutes || 30;
  const maxConcurrent = daySchedule.maxConcurrentBookings || 1;

  const activeBookings = await bookingCollection
    .find({
      branchId,
      bookingDate: date,
      ...(excludeBookingId && { _id: { $ne: excludeBookingId } }),
    })
    .toArray();

  const nonCancelled = activeBookings.filter((b) => {
    const effectiveStatus = b.bookingStatus || b.status;
    return ACTIVE_BOOKING_STATUSES.includes(effectiveStatus);
  });

  const bookingsByTime = new Map();
  for (const booking of nonCancelled) {
    const list = bookingsByTime.get(booking.bookingTime) || [];
    list.push(booking);
    bookingsByTime.set(booking.bookingTime, list);
  }

  const slots = [];
  for (let current = openMin; current + slotDuration <= closeMin; current += slotDuration) {
    const time = minutesToTime(current);
    const matching = bookingsByTime.get(time) || [];
    const bookedCount = matching.length;
    slots.push({
      time,
      bookedCount,
      maxConcurrentBookings: maxConcurrent,
      available: bookedCount < maxConcurrent,
      bookings: matching,
    });
  }

  return {
    date,
    isOpen: true,
    openTime: daySchedule.openTime,
    closeTime: daySchedule.closeTime,
    slotDurationMinutes: slotDuration,
    maxConcurrentBookings: maxConcurrent,
    slots,
  };
};

module.exports = {
  DATE_ISO_REGEX,
  TIME_24H_REGEX,
  isValidIsoDate,
  computeDateSlots,
};
