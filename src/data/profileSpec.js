/* The Profile page's spec, imported directly from the YAML so it is the
   single source of truth. See home-assistant/profile.yaml. */
import profileSpec from "../../home-assistant/profile.yaml";

const elements = Object.fromEntries(
  (profileSpec.elements ?? []).map((element) => [element.id, element]),
);

/* The conversation agent that writes the AI summary on the automation detail
   page (automation_ai_summary element). null → the card is hidden. */
export const aiSummaryAgent = elements.automation_ai_summary?.entity ?? null;

export const automationPolicy = {
  maxEntities: profileSpec.automation_policy?.max_entities ?? 250,
  allowTemplates: profileSpec.automation_policy?.allow_templates === true,
  allowedModes: [...(profileSpec.automation_policy?.allowed_modes ?? ["single"])],
  allowedTriggers: [...(profileSpec.automation_policy?.allowed_triggers ?? [])],
  allowedConditions: [...(profileSpec.automation_policy?.allowed_conditions ?? [])],
  dangerousServices: [...(profileSpec.automation_policy?.dangerous_services ?? [])],
  allowedDomains: [...(profileSpec.automation_policy?.allowed_domains ?? [])],
  allowedServices: [...(profileSpec.automation_policy?.allowed_services ?? [])],
};
