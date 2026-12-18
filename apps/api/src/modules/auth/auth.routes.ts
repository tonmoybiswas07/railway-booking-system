import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler } from "../../lib/async-handler";
import { validateBody } from "../../middlewares/validate";
import { requireAuth } from "../../middlewares/auth";
import { loginSchema, registerSchema } from "./auth.schema";
import { login, logout, registerPassenger } from "./auth.service";
import { clearSessionCookie } from "../../lib/auth";

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests, try again later." } },
});

authRouter.post(
  "/register",
  authLimiter,
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const result = await registerPassenger(req.body, res);
    res.status(201).json({ data: result });
  }),
);

authRouter.post(
  "/login",
  authLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await login(req.body, res);
    res.status(200).json({ data: result });
  }),
);

authRouter.post(
  "/logout",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await logout(req.sessionToken, res);
    clearSessionCookie(res);
    res.status(200).json({ data: result });
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(200).json({ data: { user: req.authUser } });
  }),
);
