import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { corsOrigins, env } from "./config/env";
import { requestId } from "./middlewares/request-id";
import { notFoundHandler } from "./middlewares/not-found";
import { errorHandler } from "./middlewares/error-handler";
import { healthRouter } from "./routes/health.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { adminUsersRouter, usersRouter } from "./modules/users/user.routes";
import { stationsRouter, adminStationsRouter } from "./modules/stations/station.routes";
import { adminTrainsRouter } from "./modules/trains/train.routes";
import { adminRoutesRouter } from "./modules/routes/route.routes";
import { adminSchedulesRouter } from "./modules/schedules/schedule.routes";
import { adminOccurrencesRouter } from "./modules/schedules/occurrence.routes";
import { searchRouter, occurrencesRouter } from "./modules/search/search.routes";
import { bookingsRouter } from "./modules/bookings/booking.routes";
import { ticketsRouter } from "./modules/tickets/ticket.routes";
import { paymentsRouter } from "./modules/payments/payment.routes";
import { refundsRouter } from "./modules/refunds/refund.routes";
import { adminDashboardRouter } from "./modules/admin/dashboard.routes";
import { adminBookingsRouter } from "./modules/bookings/admin-booking.routes";
import { adminPaymentsRouter } from "./modules/payments/admin-payment.routes";
import { adminPassengersRouter } from "./modules/passengers/admin-passenger.routes";
import { adminAuditLogsRouter } from "./modules/audit/audit.routes";
import { adminSettingsRouter } from "./modules/settings/setting.routes";

declare module "express-serve-static-core" {
  interface Request {
    rawBody?: Buffer;
  }
}

export const app = express();

if (env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: true,
  }),
);
app.use(requestId);
const captureRawBody = (req: express.Request, _res: express.Response, buf: Buffer) => {
  if (Buffer.isBuffer(buf) && buf.length > 0) req.rawBody = Buffer.from(buf);
};
app.use(express.json({ limit: "1mb", verify: captureRawBody }));
app.use(express.urlencoded({ extended: false, limit: "1mb", verify: captureRawBody }));
app.use(cookieParser());

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests, try again later." } },
});
app.use("/api/", apiLimiter);

app.get("/", (_req, res) => {
  res.status(200).json({
    data: {
      name: "Railway Ticket System API",
      status: "ok",
    },
  });
});

app.use("/api/v1", healthRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", usersRouter);
app.use("/api/v1/stations", stationsRouter);
app.use("/api/v1/admin/users", adminUsersRouter);
app.use("/api/v1/admin/stations", adminStationsRouter);
app.use("/api/v1/admin/trains", adminTrainsRouter);
app.use("/api/v1/admin/routes", adminRoutesRouter);
app.use("/api/v1/admin/schedules", adminSchedulesRouter);
app.use("/api/v1/admin/occurrences", adminOccurrencesRouter);
app.use("/api/v1/search", searchRouter);
app.use("/api/v1/occurrences", occurrencesRouter);
app.use("/api/v1/bookings", bookingsRouter);
app.use("/api/v1/tickets", ticketsRouter);
app.use("/api/v1/payments", paymentsRouter);
app.use("/api/v1/admin/refunds", refundsRouter);
app.use("/api/v1/admin/dashboard", adminDashboardRouter);
app.use("/api/v1/admin/bookings", adminBookingsRouter);
app.use("/api/v1/admin/payments", adminPaymentsRouter);
app.use("/api/v1/admin/passengers", adminPassengersRouter);
app.use("/api/v1/admin/audit-logs", adminAuditLogsRouter);
app.use("/api/v1/admin/settings", adminSettingsRouter);

app.use(notFoundHandler);
app.use(errorHandler);
