// File to hold general utility functions and variables. 

export const spaceTypes = { standard: "Standard", accessible: "Accessible", ev: "EV charging", compact: "Compact" };
export const statuses = { available: "Available", reserved: "Reserved", held: "Reserved", occupied: "Occupied", active: "Occupied", completed: "Completed", expired: "Expired", blocked: "Blocked", cancelled: "Cancelled" };

// Currency formatting.
export function money(cents) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

// Date and time formatting.
export function dateTime(value) {
  return new Date(value).toLocaleString();
}