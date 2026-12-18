import { Router } from "express";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody } from "../../middlewares/validate";
import { updateSettingsSchema } from "./setting.schema";
import { getApprovedSettings, updateApprovedSettings } from "./setting.service";

export const adminSettingsRouter = Router();
adminSettingsRouter.use(requireAuth, requireRole("super_admin"));

adminSettingsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const settings = await getApprovedSettings();
    res.status(200).json({ data: { settings } });
  }),
);

adminSettingsRouter.patch(
  "/",
  validateBody(updateSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      settings: Partial<Record<"booking.holdMinutes" | "cancellation.windowHours", number>>;
    };
    const result = await updateApprovedSettings({
      settings: body.settings,
      actor: { id: req.authUser!.id, role: req.authUser!.role },
      requestId: req.requestId,
    });
    res.status(200).json({ data: result });
  }),
);
