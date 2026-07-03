import { defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { fetchEvents } from "../services/homeAssistant.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height
const POLL_MS = 5000; // event listeners change rarely, but keep the counts live

export default defineComponent({
  name: "EventsView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    const events = ref([]); // [{ event, listener_count }] busiest first
    const error = ref("");
    const loaded = ref(false);

    // Poll the live event bus (GET /api/events) — every event type Home
    // Assistant is running right now, with its active listener count.
    onMounted(() => {
      const refresh = async () => {
        try {
          const list = await fetchEvents();
          events.value = [...list].sort(
            (a, b) => b.listener_count - a.listener_count || a.event.localeCompare(b.event),
          );
          error.value = "";
        } catch (err) {
          error.value = err.message;
        } finally {
          loaded.value = true;
        }
      };
      refresh();
      const timer = setInterval(refresh, POLL_MS);
      onUnmounted(() => clearInterval(timer));
    });

    return () => (
      <section class="subpage" id="screen-events">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Events
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        <p class="subtle">
          {events.value.length
            ? `Live from the Home Assistant event bus — ${events.value.length} event types running.`
            : "Live from the Home Assistant event bus."}
        </p>

        {error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}

        {!error.value && loaded.value && !events.value.length && (
          <p class="subtle">No events reported.</p>
        )}

        <div class="zones" style="margin-bottom:14px">
          {events.value.map((item) => (
            <div class="zone" key={item.event}>
              <div class="ic neutral">
                <Icon name="bolt" fill />
              </div>
              <div class="nm" style="word-break:break-all">
                {item.event}
              </div>
              <div class="pill-status ok">
                <span class="pd"></span>
                {item.listener_count} listener{item.listener_count === 1 ? "" : "s"}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  },
});
