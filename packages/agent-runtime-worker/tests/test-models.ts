import { TEST_MODEL_ID, TEST_VISION_MODEL_ID } from "@magi/agent-config";
import { parseModel } from "../src/models.js";

/** The integration tests' models: cheap ones, overridden by `MODEL` / `VISION_MODEL` for a run. */
export const TEST_MODEL = parseModel(process.env.MODEL ?? TEST_MODEL_ID);
export const TEST_VISION_MODEL = parseModel(
	process.env.VISION_MODEL ?? TEST_VISION_MODEL_ID,
);
