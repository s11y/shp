import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("b/:slug", "routes/book.tsx"),
  route("google", "routes/guest-google.tsx"),
  route("r/:id", "routes/booking.tsx"),
  route("r/:id/event.ics", "routes/booking-ics.ts"),
  route("p/:id", "routes/poll.tsx"),
  route("p/:id/event.ics", "routes/poll-ics.ts"),
  route("feed/:token", "routes/feed.ts"),
  route("admin", "routes/admin.tsx", [
    index("routes/admin.home.tsx"),
    route("pages/:id", "routes/admin.page.tsx"),
    route("polls/new", "routes/admin.poll-new.tsx"),
    route("polls/:id", "routes/admin.poll.tsx"),
    route("calendars", "routes/admin.calendars.tsx"),
    route("calendars/google", "routes/admin.google.ts"),
    route("team", "routes/admin.team.tsx"),
  ]),
] satisfies RouteConfig;
