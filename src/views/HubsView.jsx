import { defineComponent } from "vue";
import { restartLive } from "../services/haLive.js";
import { clearConfig, getConfig, saveConfig, verifyConnection } from "../services/homeAssistant.js";
import ConnectionPage from "../components/ConnectionPage.jsx";

const connection = {
  get: getConfig,
  save: saveConfig,
  clear: clearConfig,
  verify: verifyConnection,
};

export default defineComponent({
  name: "HubsView",
  setup() {
    return () => (
      <ConnectionPage
        id="screen-hubs"
        title="Connected hubs"
        intro="Connect a Home Assistant instance to control it from this dashboard."
        name="Home Assistant"
        urlPlaceholder="https://homeassistant.local:8123"
        tokenPlaceholder="Long-lived access token"
        connection={connection}
        changed={restartLive} // reconnect the live push with the new URL/token
      />
    );
  },
});
