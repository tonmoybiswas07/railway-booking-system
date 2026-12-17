import express from "express";
import cors from "cors";
import helmet from "helmet";
import { corsOrigins } from "./config/env";
import { requestId } from "./middlewares/request-id";
import { notFoundHandler } from "./middlewares/not-found";
import { errorHandler } from "./middlewares/error-handler";
import { healthRouter } from "./routes/health.routes";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(requestId);

app.get("/", (_req, res) => {
  res.status(200).json({
    data: {
      name: "Railway Ticket System API",
      status: "ok",
    },
  });
});

app.use("/api/v1", healthRouter);

app.use(notFoundHandler);
app.use(errorHandler);
