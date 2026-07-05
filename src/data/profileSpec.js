/* The Profile page's spec, imported directly from the YAML so it is the
   single source of truth. See home-assistant/profile.yaml. */
import profileSpec from "../../home-assistant/profile.yaml";

const elements = Object.fromEntries(
  (profileSpec.elements ?? []).map((element) => [element.id, element]),
);

/* The conversation agent that writes the AI summary on the automation detail
   page (automation_ai_summary element). null → the card is hidden. */
export const aiSummaryAgent = elements.automation_ai_summary?.entity ?? null;
