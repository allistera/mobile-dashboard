import { defineComponent, ref } from "vue";
import { RouterLink } from "vue-router";
import { usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { fetchDownloads, sabnzbdConnection } from "../services/sabnzbd.js";
import Icon from "./Icon.jsx";

const POLL_MS = 5000; // speed and time left go stale quickly

/* Current SABnzbd downloads with the overall speed and time remaining. */
export default defineComponent({
  name: "DownloadQueue",
  setup() {
    const connected = sabnzbdConnection.get() !== null;
    const queue = ref(null); // null until loaded, and again after a failure
    const error = ref("");
    let loading = false;

    usePollWhileVisible(async () => {
      if (!connected || loading) return; // a slow reply must not pile up polls
      loading = true;
      try {
        queue.value = await fetchDownloads();
        error.value = "";
      } catch (err) {
        queue.value = null; // don't pass old speeds off as current
        error.value = err.message;
      } finally {
        loading = false;
      }
    }, POLL_MS);

    const summary = () => {
      const { paused, speed, timeLeft } = queue.value;
      if (paused) return "Paused";
      return [speed, timeLeft && `${timeLeft} left`].filter(Boolean).join(" · ");
    };

    const renderItem = (item) => (
      <li class="disk" key={item.id}>
        <div class="row-between">
          <span class="nm">{item.name}</span>
          <span class="pct">{item.percent}%</span>
        </div>
        <div
          class="disk-bar"
          role="progressbar"
          aria-label={`${item.name} downloaded`}
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={item.percent}
        >
          <div style={{ width: `${item.percent}%` }}></div>
        </div>
        <span class="subtle">
          {[item.size, item.timeLeft ? `${item.timeLeft} left` : item.status]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </li>
    );

    const renderBody = () => {
      if (!connected) {
        return (
          <p class="subtle">
            <RouterLink to="/integrations/sabnzbd" class="section-link accent">
              Connect SABnzbd
            </RouterLink>{" "}
            to see downloads.
          </p>
        );
      }
      if (error.value) {
        return (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        );
      }
      if (!queue.value) return <p class="subtle">Loading downloads…</p>;
      if (!queue.value.items.length) return <p class="subtle">Nothing downloading.</p>;
      return (
        <>
          <ul class="zones downloads" aria-label="Current downloads">
            {queue.value.items.map(renderItem)}
          </ul>
          {queue.value.more > 0 && <p class="subtle">{queue.value.more} more in the queue</p>}
        </>
      );
    };

    return () => (
      <>
        <div class="row-between">
          <span class="section-head">Downloads</span>
          {queue.value?.items.length > 0 && <span class="section-link">{summary()}</span>}
        </div>
        {renderBody()}
      </>
    );
  },
});
