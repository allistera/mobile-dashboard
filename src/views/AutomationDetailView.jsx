import { defineComponent, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { fetchAllStates, fetchAutomationConfig } from "../services/homeAssistant.js";
import { describeAutomation } from "../services/automationText.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height

/* Render a list of { text, children? } items as nested steps. */
function renderSteps(items, depth = 0) {
  return items.map((item, index) => (
    <div key={`${depth}-${index}`}>
      <div class="step" style={depth ? `padding-left:${depth * 18}px` : undefined}>
        <span class="sd"></span>
        <span class="st">{item.text}</span>
      </div>
      {item.children?.length ? renderSteps(item.children, depth + 1) : null}
    </div>
  ));
}

export default defineComponent({
  name: "AutomationDetailView",
  setup() {
    const route = useRoute();
    const router = useRouter();
    const close = () => router.push("/automations");
    useEscape(close);

    const name = ref("Automation");
    const meta = ref(""); // "Enabled · single mode · last run 2 hr ago"
    const description = ref("");
    const sections = ref(null); // { triggers, conditions, actions }
    const error = ref("");
    const note = ref("");

    // Resolve the automation's state (for its name + numeric id), build the
    // friendly-name map for every entity it references, then translate its
    // config into readable sentences.
    onMounted(async () => {
      try {
        const states = await fetchAllStates();
        const names = {};
        for (const state of states) {
          names[state.entity_id] = state.attributes?.friendly_name ?? state.entity_id;
        }
        const nameOf = (id) => (typeof id === "string" ? (names[id] ?? id) : String(id));

        const target = `automation.${String(route.params.id)}`;
        const me = states.find((state) => state.entity_id === target);
        if (!me) throw new Error("Automation not found.");
        name.value = me.attributes?.friendly_name ?? me.entity_id;
        const last = me.attributes?.last_triggered;
        meta.value = [
          me.state === "on" ? "Enabled" : "Disabled",
          me.attributes?.mode ? `${me.attributes.mode} mode` : "",
          last ? `last run ${new Date(last).toLocaleString("en-GB")}` : "never triggered",
        ]
          .filter(Boolean)
          .join(" · ");

        try {
          const config = await fetchAutomationConfig(me.attributes?.id);
          description.value = config.description ?? "";
          sections.value = describeAutomation(config, nameOf);
        } catch {
          note.value =
            "This automation's full config isn't readable over the API (it is likely YAML-defined), so only its status is shown.";
        }
      } catch (err) {
        error.value = err.message;
      }
    });

    const section = (title, subtitle, items) =>
      items.length > 0 && (
        <div class="group" style="margin-bottom:2px">
          <div class="ghead">
            <span class="gt">{title}</span>
            <span class="gc">{subtitle}</span>
          </div>
          <div class="steps">{renderSteps(items)}</div>
        </div>
      );

    return () => (
      <section class="subpage" id="screen-automation-detail">
        <div class="row-between" style="padding-top:4px">
          <div style="min-width:0">
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:22px;margin-top:1px">
              {name.value}
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        <p class="subtle">{meta.value}</p>
        {description.value && <p class="subtle">{description.value}</p>}

        {error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}
        {note.value && <p class="subtle">{note.value}</p>}

        {sections.value && (
          <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:14px">
            {section("When", "any of these happen", sections.value.triggers)}
            {section("But only if", "all of these hold", sections.value.conditions)}
            {section("Then", "run these steps in order", sections.value.actions)}
          </div>
        )}
      </section>
    );
  },
});
