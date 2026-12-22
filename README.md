# Car Wash Booking Platform

A full-stack, location-based car wash booking and management platform built with Node.js, Express 5, MongoDB Native Driver, and JWT authentication.

The platform allows customers to discover car wash branches based on location, explore available services, book appointments, and pay online.

The system supports multiple branches, with each branch managing its own bookings and operations. Admin has centralized control over the entire platform.

---

# 1. Project Overview

## User Roles

The platform has exactly three roles:

### 1. Customer

- Register and log in.
- Manage personal profile.
- Find nearby car wash branches.
- Browse branches by location.
- View branch details.
- Explore available services.
- Select a branch and service.
- Select booking date and available time slot.
- Enter vehicle and contact information.
- Make online payments.
- View booking history.
- Track booking status.
- Cancel eligible bookings.
- Submit reviews and ratings.

### 2. Branch

Each branch represents a physical car wash location. The platform can have multiple branches.

- Log in to its branch account.
- Manage branch profile.
- Update branch name, logo, images, address, and contact information.
- Manage branch operating hours.
- Manage branch service availability.
- Set branch-specific service prices where permitted.
- Manage available booking time slots.
- View bookings belonging to its branch.
- View customer and vehicle information.
- Confirm eligible bookings.
- Update booking status.
- Cancel bookings according to platform rules.
- View branch booking statistics.
- View branch revenue and payment history.

A branch must never access another branch's private bookings or financial information.

### 3. Admin

Admin controls the entire platform.

- Manage customers.
- Create and manage branches.
- Activate and deactivate branches.
- Manage branch accounts and credentials.
- Approve or reject branch registration requests, if applications are enabled.
- Manage global services and categories.
- Manage all branch services.
- Manage all bookings.
- View and manage payments.
- Handle refunds.
- View all customers and branches.
- Manage reviews.
- View platform-wide analytics.
- View revenue reports.
- Configure platform settings.

---

# 2. Technology Stack

## Backend

- Node.js
- Express 5
- JavaScript (CommonJS)
- MongoDB Native Driver
- JWT Authentication
- bcryptjs
- express-validator
- dotenv
- cors

## Payment

- Stripe Checkout
- Stripe Webhooks
- Payment verification

## Frontend (Planned)

- Next.js (App Router)
- React
- TypeScript
- Tailwind CSS
- React Hook Form
- Zod
- TanStack Query
- Axios
- shadcn/ui

---

# 3. Existing Backend Structure

```text
carwash-server/
│
├── config/
│   ├── db.js
│   ├── indexes.js
│   └── stripe.js
│
├── controllers/
│   ├── booking.controllers.js
│   ├── branch.controllers.js
│   ├── category.controllers.js
│   ├── dashboard.controllers.js
│   ├── notification.controllers.js
│   ├── payment.controllers.js
│   ├── review.controllers.js
│   ├── service.controllers.js
│   ├── user.controllers.js
│   └── vehicle.controllers.js
│
├── data/
│   └── services.json
│
├── middlewares/
│   ├── auth.middleware.js
│   ├── booking.validation.js
│   ├── branch.validation.js
│   ├── category.validation.js
│   ├── error.middleware.js
│   ├── not-found.middleware.js
│   ├── payment.validation.js
│   ├── review.validation.js
│   ├── service.validation.js
│   ├── user.validation.js
│   └── vehicle.validation.js
│
├── models/
│   ├── availability.models.js
│   ├── booking.models.js
│   ├── branch.models.js
│   ├── branchService.models.js
│   ├── category.models.js
│   ├── notification.models.js
│   ├── payment.models.js
│   ├── review.models.js
│   ├── service.models.js
│   ├── user.models.js
│   └── vehicle.models.js
│
├── postman/
│
├── routes/
│   ├── booking.routes.js
│   ├── branch.routes.js
│   ├── category.routes.js
│   ├── dashboard.routes.js
│   ├── notification.routes.js
│   ├── payment.routes.js
│   ├── review.routes.js
│   ├── service.routers.js
│   ├── user.router.js
│   └── vehicle.routes.js
│
├── tests/
│   ├── auth.test.js
│   ├── booking.test.js
│   ├── branch.test.js
│   ├── helpers.js
│   ├── payment.test.js
│   └── remaining.test.js
│
├── utils/
│   ├── availability.js
│   ├── constants.js
│   ├── notifications.js
│   ├── seedCategories.js
│   └── seedServices.js
│
├── .gitignore
├── index.js
├── package.json
└── README.md
```

---

# 4. Backend Implementation Status

## Phase 1: Project Setup and Configuration

- [x] Initialize Node.js project.
- [x] Install dependencies.
- [x] Configure Express 5.
- [x] Configure MongoDB connection.
- [x] Configure environment variables.
- [x] Configure CORS.
- [x] Configure centralized error handling.
- [x] Create server entry point.
- [x] Test server connection.

## Phase 2: Authentication and Authorization

- [x] Customer registration.
- [x] Customer login.
- [x] Password hashing with bcryptjs.
- [x] JWT token generation.
- [x] JWT verification middleware.
- [x] Role-based authorization middleware.
- [x] Default customer role during registration.

- [x] Finalize the three roles: customer, branch, admin.
- [x] Implement secure branch account creation.
- [x] Implement admin-only branch management. (Branch account creation, listing, and status management via `/users/branch` and `/users/:id/status`; full Branch module is in Phase 4.)
- [x] Add branch account authentication.
- [x] Add profile management.
- [x] Add password change functionality.
- [x] Add account activation/deactivation.
- [x] Add appropriate authorization restrictions for each role.

## Phase 3: Service Management

- [x] Create service model.
- [x] Create service controller.
- [x] Create service routes.
- [x] Create service validation.
- [x] Implement service creation. (Restricted exclusively to the `branch` role; `admin` can edit, manage status, and delete services, while `branch` owners can create and manage their own.)
- [x] Implement service listing.
- [x] Implement single service details.
- [x] Implement service update.
- [x] Implement service deletion.
- [x] Implement search.
- [x] Implement price filtering.
- [x] Implement pagination.
- [x] Implement initial service seeding.

- [x] Add service categories.
- [x] Add service images.
- [x] Add service duration.
- [x] Add active/inactive status.
- [x] Separate global service definitions from branch-specific service availability.
- [x] Allow branches to enable or disable available services.
- [x] Implement branch-specific pricing if required.

## Phase 4: Branch Management

**Status: Implemented.**

Create a new branch module.

Branch data structure:

```js
{
  name,
  slug,
  description,
  logo,
  coverImage,

  phone,
  email,

  address,
  city,
  area,
  postalCode,

  location: {
    type: "Point",
    coordinates: [longitude, latitude]
  },

  openingHours: [],

  ownerName,
  userId,

  isActive,
  createdAt,
  updatedAt
}
```

Implementation tasks:

- [x] Create branch model.
- [x] Create branch controller.
- [x] Create branch routes.
- [x] Create branch validation.
- [x] Create branch registration/creation logic.
- [x] Implement admin-only and branch self-service branch creation (`POST /api/v1/branches`, `GET/PATCH /api/v1/branches/my`).
- [x] Implement branch login/account association.
- [x] Implement branch profile update.
- [x] Implement branch listing.
- [x] Implement single branch details.
- [x] Implement branch activation/deactivation.
- [x] Implement branch search.
- [x] Implement city and area filtering.
- [x] Implement nearby branch search using MongoDB geospatial queries.
- [x] Create a `2dsphere` index for branch coordinates.
- [x] Ensure branch users can only manage their own branch.

## Phase 5: Vehicle Management

**Status: Implemented.**

Create a vehicle collection.

```js
{
  userId,
  vehicleName,
  brand,
  model,
  year,
  color,
  registrationNumber,
  createdAt,
  updatedAt
}
```

Implementation tasks:

- [x] Create vehicle model.
- [x] Create vehicle controller.
- [x] Create vehicle routes.
- [x] Create vehicle validation.
- [x] Add vehicle.
- [x] View customer vehicles.
- [x] View single vehicle.
- [x] Update vehicle.
- [x] Delete vehicle.
- [x] Ensure customers can only manage their own vehicles.

## Phase 6: Booking Management

**Status: Implemented.**

### Already completed

- [x] Create booking model.
- [x] Create booking controller.
- [x] Create booking routes.
- [x] Create booking validation.
- [x] Create booking.
- [x] List bookings.
- [x] Get single booking.
- [x] Update booking.
- [x] Delete booking.
- [x] Customer booking ownership.
- [x] Admin access to all bookings.
- [x] Search bookings.
- [x] Filter by booking status.
- [x] Date filtering.
- [x] Sorting.
- [x] Pagination.
- [x] Booking statistics.
- [x] Service-wise booking statistics.

### Completed multi-branch booking enhancements

- [x] Add branchId to bookings.
- [x] Add vehicleId to bookings.
- [x] Add branch-specific service validation.
- [x] Add branch availability validation.
- [x] Implement available booking dates.
- [x] Implement available time slots.
- [x] Prevent duplicate bookings for the same branch and time slot.
- [x] Add booking confirmation workflow.
- [x] Add booking cancellation rules.
- [x] Separate booking status from payment status.
- [x] Add booking status history.
- [x] Restrict branch booking access to its own branch.
- [x] Add branch-specific booking statistics.

Suggested booking statuses:

- pending_payment
- confirmed
- in_progress
- completed
- cancelled

## Phase 7: Branch Availability Management

**Status: Implemented.**

Each branch needs its own operating schedule.

Implementation tasks:

- [x] Create branch availability model.
- [x] Configure branch operating days.
- [x] Configure opening and closing times.
- [x] Configure available appointment slots.
- [x] Support unavailable dates and holidays.
- [x] Calculate available slots.
- [x] Check existing confirmed bookings.
- [x] Prevent double booking.
- [x] Handle concurrent booking requests safely.

## Phase 8: Payment Integration

**Status: Implemented.**

Use Stripe Checkout for online payments.

Create a payment collection.

```js
{
  bookingId,
  userId,
  branchId,

  amount,
  currency,

  paymentMethod,
  transactionId,
  checkoutSessionId,

  status,
  paidAt,

  createdAt,
  updatedAt
}
```

Payment statuses:

- pending
- paid
- failed
- refunded

Implementation tasks:

- [x] Install Stripe SDK.
- [x] Configure Stripe secret key.
- [x] Create payment model.
- [x] Create payment controller.
- [x] Create payment routes.
- [x] Create Stripe Checkout Session.
- [x] Calculate booking amount on the backend.
- [x] Verify Stripe webhook signatures.
- [x] Handle successful payments.
- [x] Handle failed payments.
- [x] Prevent duplicate webhook processing.
- [x] Update booking after verified payment.
- [x] Implement payment history.
- [x] Implement admin payment management.
- [x] Implement refund functionality.
- [x] Implement payment statistics.
- [ ] Test with Stripe test mode.

Important rules:

- Never trust the amount sent by the frontend.
- Never confirm a paid booking from a frontend redirect alone.
- Verify payments through Stripe webhooks.
- Set the backend `STRIPE_SECRET_KEY` to a valid Stripe secret key (`sk_test_...` or `sk_live_...`) and use the matching webhook signing secret. Do not use the frontend publishable key (`pk_...`) as the secret key. Keep test keys for test-mode Checkout and live keys for live-mode Checkout.
- Prevent multiple successful payments for one booking.
- Preserve transaction history.
- Never store card numbers or CVC codes.

## Phase 9: Reviews and Ratings

**Status: Implemented.**

- [x] Create review model.
- [x] Create review controller.
- [x] Create review routes.
- [x] Create review validation.
- [x] Allow customers to review completed bookings.
- [x] Add star ratings.
- [x] Display branch reviews.
- [x] Display service reviews if required.
- [x] Calculate average branch rating.
- [x] Admin review moderation.
- [x] Prevent duplicate reviews for the same booking.

## Phase 10: Dashboard Analytics

**Status: Implemented.**

### Existing

- [x] Booking statistics.
- [x] Booking status counts.
- [x] Completed booking revenue.
- [x] Average booking value.
- [x] Service-wise statistics.

### Role-Based Dashboards

Admin dashboard:

- [x] Total customers.
- [x] Total branches.
- [x] Active branches.
- [x] Total bookings.
- [x] Today's bookings.
- [x] Completed bookings.
- [x] Cancelled bookings.
- [x] Total verified payment revenue.
- [x] Monthly revenue.
- [x] Branch-wise revenue.
- [x] Popular services.
- [x] Recent bookings.

Branch dashboard:

- [x] Total branch bookings.
- [x] Today's bookings.
- [x] Pending bookings.
- [x] Completed bookings.
- [x] Branch revenue.
- [x] Popular branch services.
- [x] Recent branch bookings.

Customer dashboard:

- [x] Total bookings.
- [x] Upcoming bookings.
- [x] Completed bookings.
- [x] Cancelled bookings.
- [x] Payment history.

Important: Revenue analytics should use verified successful payment records, not simply completed booking records.

## Phase 11: Notifications

**Status: Implemented.**

- [x] Booking confirmation.
- [x] Payment success notification.
- [x] Payment failure notification.
- [x] Booking cancellation notification.
- [x] Booking completion notification.
- [x] Email notifications. (Dispatched via pluggable `app.locals.mailer` transport and persisted in `notifications` collection.)

## Phase 12: Security and Testing

- [x] Validate all request bodies.
- [x] Validate MongoDB ObjectIds.
- [x] Protect all private routes.
- [x] Implement strict role authorization.
- [x] Implement branch ownership checks.
- [x] Prevent unauthorized booking updates.
- [x] Protect payment webhook endpoints.
- [x] Prevent price manipulation.
- [x] Prevent duplicate booking slots.
- [x] Test customer APIs.
- [x] Test branch APIs.
- [x] Test admin APIs.
- [x] Test payment success and failure.
- [x] Test refund workflow.
- [x] Test error responses.
- [ ] Test all APIs using Postman.

---

# 5. Suggested Final Backend Structure

```text
carwash-server/
│
├── config/
│   ├── db.js
│   └── stripe.js
│
├── controllers/
│   ├── user.controllers.js
│   ├── branch.controllers.js
│   ├── service.controllers.js
│   ├── vehicle.controllers.js
│   ├── booking.controllers.js
│   ├── availability.controllers.js
│   ├── payment.controllers.js
│   ├── review.controllers.js
│   └── dashboard.controllers.js
│
├── data/
│   └── services.json
│
├── middlewares/
│   ├── auth.middleware.js
│   ├── role.middleware.js
│   ├── error.middleware.js
│   ├── not-found.middleware.js
│   ├── booking.validation.js
│   ├── branch.validation.js
│   ├── service.validation.js
│   ├── vehicle.validation.js
│   ├── payment.validation.js
│   └── review.validation.js
│
├── models/
│   ├── user.models.js
│   ├── branch.models.js
│   ├── service.models.js
│   ├── vehicle.models.js
│   ├── booking.models.js
│   ├── availability.models.js
│   ├── payment.models.js
│   └── review.models.js
│
├── routes/
│   ├── user.routes.js
│   ├── branch.routes.js
│   ├── service.routes.js
│   ├── vehicle.routes.js
│   ├── booking.routes.js
│   ├── availability.routes.js
│   ├── payment.routes.js
│   ├── review.routes.js
│   └── dashboard.routes.js
│
├── utils/
│   ├── seedServices.js
│   └── ...
│
├── postman/
├── .env
├── .gitignore
├── index.js
├── package.json
└── README.md
```

---

# 6. Recommended API Endpoint Structure

Base URL: `/api/v1`

| Module | Main endpoints |
|---|---|
| Users | `/users/register`, `/users/login`, `/users/profile` |
| Branches | `/branches`, `/branches/my`, `/branches/:id`, `/branches/nearby` |
| Services | `/services`, `/services/categories`, `/services/:id` |
| Categories | `/categories`, `/categories/:id` |
| Branch services | `/branches/:branchId/services` |
| Vehicles | `/vehicles`, `/vehicles/my` |
| Bookings | `/bookings`, `/bookings/my`, `/bookings/:id` |
| Availability | `/branches/:branchId/availability` |
| Payments | `/payments/create-checkout`, `/payments/verify-session`, `/payments/:id/status`, `/payments/my` |
| Reviews | `/reviews`, `/reviews/branch/:branchId` |
| Dashboard | `/dashboard/admin`, `/dashboard/branch`, `/dashboard/customer` |

All endpoints must have appropriate authentication, role authorization, ownership checks, and validation.

---

# 7. Frontend Development Plan

Frontend will be developed after the backend core functionality is complete.

## Public Website

- Homepage
- Services
- Service details
- Branch listing
- Nearby branches
- Branch details
- About
- Contact
- Login
- Registration

## Customer Dashboard

- Dashboard overview
- Profile management
- Find branches
- My vehicles
- Add vehicle
- Booking process
- Checkout
- Payment result
- My bookings
- Booking details
- Payment history
- Reviews

## Branch Dashboard

- Dashboard overview
- Branch profile
- Branch information
- Service management
- Service pricing
- Availability management
- Booking management
- Booking details
- Booking status management
- Revenue statistics
- Payment history

## Admin Dashboard

- Dashboard overview
- Customer management
- Branch management
- Create branch
- Edit branch
- Service categories
- Global services
- Branch services
- All bookings
- Booking details
- Payment management
- Refund management
- Review management
- Analytics and reports
- Platform settings

---

# 8. Frontend Development Order

1. Initialize Next.js project.
2. Configure TypeScript and Tailwind CSS.
3. Configure fonts and global styles.
4. Create shared UI components.
5. Create public website layout.
6. Build homepage.
7. Build service listing and details.
8. Build branch listing and details.
9. Build login and registration.
10. Configure API client.
11. Configure authentication and session handling.
12. Create role-based layouts and route protection.
13. Build customer dashboard.
14. Build vehicle management.
15. Build booking flow.
16. Build payment checkout.
17. Build customer booking history.
18. Build branch dashboard.
19. Build branch service management.
20. Build branch availability management.
21. Build branch booking management.
22. Build admin dashboard.
23. Build customer and branch management.
24. Build service and payment management.
25. Build analytics.
26. Add loading and error pages.
27. Add not-found pages.
28. Implement responsive design.
29. Test all frontend and backend integrations.

---

# 9. Recommended Implementation Order

Follow this exact order for the remaining backend work:

| Order | Module | Priority |
|---|---|---|
| 1 | Finalize three roles and authorization | Critical |
| 2 | Branch management | Critical |
| 3 | Global and branch-specific services | Critical |
| 4 | Vehicle management | High |
| 5 | Booking improvements with branchId | Critical |
| 6 | Branch availability and time slots | Critical |
| 7 | Stripe payment integration | Critical |
| 8 | Branch booking management | High |
| 9 | Reviews and ratings | Medium |
| 10 | Dashboard analytics | High |
| 11 | Notifications | Medium |
| 12 | Security and complete testing | Critical |

---

# 10. Important Business Rules

1. A customer can book services from multiple branches.
2. Each booking belongs to exactly one branch.
3. Each branch account is associated with its own branch.
4. Branch accounts cannot access another branch's private information.
5. Admin can access all branches and their records.
6. A branch can only manage services enabled for that branch.
7. Service prices must be calculated and verified by the backend.
8. A booking must have a valid branch, service, customer, date, and time slot.
9. A time slot cannot be double-booked.
10. A booking should be confirmed only after successful payment verification.
11. Booking status and payment status must be separate.
12. Payment records must be preserved.
13. Customers can only access their own bookings and vehicles.
14. Branches cannot change global platform settings.

---

# 11. Current Project Progress

**Completed:** All backend core modules (Phases 1–12): initial foundation, three-role authentication & authorization (`customer`, `branch`, `admin`), global & branch-specific services (with categories, images, duration, active/inactive status), branch management with `2dsphere` geospatial nearby search, vehicle management, multi-branch booking management with double-booking prevention, branch availability & operating hours, Stripe Checkout & webhook payment integration, reviews & ratings with branch average calculation & moderation, role-based dashboard analytics, in-app & email-hook notifications, 404/error handling, and automated test suites (`tests/*.test.js`).

**Remaining:** Live Stripe test-mode & Postman end-to-end verification against live MongoDB, plus Section 7/8 Frontend (Next.js App Router).

**Next development task: Configure live `.env` credentials (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, optional SMTP mailer), run Postman verification against live MongoDB + Stripe test mode, and build the Next.js frontend.**

---

# Project Goal

Build a production-style, multi-branch car wash booking platform where customers can discover nearby car wash locations, select services, schedule appointments, and pay online.

Each branch independently manages its own operations, while the admin controls the entire platform.