import { defineComponent, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { converse, fetchStatesMap, saveAutomationConfig } from "../services/homeAssistant.js";
import { aiSummaryAgent } from "../data/profileSpec.js";
import { describeAutomation } from "../services/automationText.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height

/* Domains worth offering the agent as building blocks (sensors are limited
   to the climate-ish ones — the full sensor list would drown the prompt). */
const PROMPT_DOMAINS = new Set([
  "light",
  "switch",
  "scene",
  "script",
  "media_player",
  "climate",
  "cover",
  "lock",
  "alarm_control_panel",
  "binary_sensor",
  "person",
  "fan",
  "vacuum",
]);

/* "entity_id — friendly name" lines the agent may use, capped for sanity. */
function entityIndex(map) {
  const lines = [];
  for (const state of Object.values(map)) {
    const domain = state.entity_id.split(".")[0];
    const deviceClass = state.attributes?.device_class ?? "";
    if (
      PROMPT_DOMAINS.has(domain) ||
      (domain === "sensor" && /temperature|humidity|illuminance/i.test(deviceClass))
    ) {
      lines.push(`${state.entity_id} — ${state.attributes?.friendly_name ?? ""}`);
    }
  }
  return lines.slice(0, 250).join("\n");
}

/* Render { text, children? } items as nested bullet points (same shape as
   the automation detail page). */
function renderSteps(items, depth = 0) {
  return items.map((item, index) => (
    <div key={`${depth}-${index}`}>
      <div class="step" style={depth ? `padding-left:${depth * 18}px` : undefined}>
        <span class="sd"></span>
        <span class="st">{item.text.charAt(0).toUpperCase() + item.text.slice(1)}</span>
      </div>
      {item.children?.length ? renderSteps(item.children, depth + 1) : null}
    </div>
  ));
}

export default defineComponent({
  name: "AutomationCreateView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/automations");
    useEscape(close);

    const request = ref("");
    const phase = ref("input"); // input | generating | review | creating
    const error = ref("");
    const config = ref(null); // the agent's proposed automation config
    const sections = ref(null); // its When / Only if / Then breakdown

    // Ask the conversation agent to design the automation as strict JSON,
    // constrained to real entity ids from the live states dump.
    const generate = async () => {
      if (!request.value.trim() || !aiSummaryAgent) return;
      phase.value = "generating";
      error.value = "";
      try {
        const map = await fetchStatesMap();
        const nameOf = (id) =>
          typeof id === "string" ? (map[id]?.attributes?.friendly_name ?? id) : String(id);
        const reply = await converse(
          "You design Home Assistant automations. Reply with ONLY a valid JSON object — no " +
            "markdown fences, no commentary — for an automation config with keys: alias, " +
            "description, triggers, conditions, actions, mode. Use modern syntax " +
            '("trigger" and "action" keys inside the items). Use ONLY entity ids from this ' +
            "list:\n" +
            entityIndex(map) +
            "\n\nRequest: " +
            request.value.trim(),
          aiSummaryAgent,
        );
        const start = reply.indexOf("{");
        const end = reply.lastIndexOf("}");
        if (start === -1 || end <= start) throw new Error("The agent didn't return a config.");
        const proposed = JSON.parse(reply.slice(start, end + 1));
        delete proposed.id; // the save path assigns the id
        proposed.mode ??= "single";
        config.value = proposed;
        sections.value = describeAutomation(proposed, nameOf);
        phase.value = "review";
      } catch (err) {
        error.value = err.message;
        phase.value = "input";
      }
    };

    // Write the reviewed config into HA (new id = timestamp, HA's own
    // convention), then return to the list where it appears on the next poll.
    const create = async () => {
      phase.value = "creating";
      error.value = "";
      try {
        await saveAutomationConfig(String(Date.now()), config.value);
        router.push("/automations");
      } catch (err) {
        error.value = err.message;
        phase.value = "review";
      }
    };

    const startOver = () => {
      phase.value = "input";
      config.value = null;
      sections.value = null;
      error.value = "";
    };

    const section = (title, subtitle, items) =>
      items?.length > 0 && (
        <div class="group" style="margin-bottom:2px">
          <div class="ghead">
            <span class="gt">{title}</span>
            <span class="gc">{subtitle}</span>
          </div>
          <div class="steps">{renderSteps(items)}</div>
        </div>
      );

    return () => (
      <section class="subpage" id="screen-automation-create">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Create Automation
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        {!aiSummaryAgent && (
          <p class="subtle">
            No AI agent is configured (profile.yaml → automation_ai_summary), so automations can't
            be designed here.
          </p>
        )}

        {error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}

        {aiSummaryAgent && phase.value === "input" && (
          <form
            class="hub-form"
            onSubmit={(event) => {
              event.preventDefault();
              generate();
            }}
          >
            <label class="field">
              <span class="field-label">What should happen?</span>
              <textarea
                class="input"
                rows="4"
                placeholder="e.g. When the back door opens after sunset, turn on the kitchen lights at 40% for 5 minutes"
                value={request.value}
                onInput={(event) => (request.value = event.target.value)}
              ></textarea>
            </label>
            <button type="submit" class="btn-primary" disabled={!request.value.trim()}>
              <Icon name="auto_awesome" fill />
              Design automation
            </button>
          </form>
        )}

        {phase.value === "generating" && (
          <div class="ai-busy" style="padding-top:40px">
            <Icon name="progress_activity" />
            <span>Designing</span>
          </div>
        )}

        {(phase.value === "review" || phase.value === "creating") && sections.value && (
          <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:14px">
            <div class="group" style="margin-bottom:2px">
              <div class="ghead">
                <span class="gt">
                  <Icon name="auto_awesome" fill /> {config.value.alias ?? "New automation"}
                </span>
              </div>
              {config.value.description && <p class="ai-text">{config.value.description}</p>}
            </div>
            {section("When", "any of these happen", sections.value.triggers)}
            {section("But only if", "all of these hold", sections.value.conditions)}
            {section("Then", "run these steps in order", sections.value.actions)}
            <button
              type="button"
              class="btn-primary"
              disabled={phase.value === "creating"}
              onClick={create}
            >
              <Icon
                name={phase.value === "creating" ? "sync" : "check"}
                fill
                class={{ spin: phase.value === "creating" }}
              />
              {phase.value === "creating" ? "Creating…" : "Create automation"}
            </button>
            <button type="button" class="btn-quiet" onClick={startOver}>
              Start over
            </button>
          </div>
        )}
      </section>
    );
  },
});
