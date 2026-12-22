import { defineComponent } from "vue";
import { seerrConnection } from "../services/seerr.js";
import ConnectionPage from "../components/ConnectionPage.jsx";

export default defineComponent({
  name: "SeerrView",
  setup() {
    return () => (
      <ConnectionPage
        id="screen-seerr"
        title="Seerr"
        intro="Connect Seerr with the API key from its Settings → General page."
        name="Seerr"
        urlPlaceholder="https://seerr.example.com"
        tokenPlaceholder="Seerr API key"
        connection={seerrConnection}
      />
    );
  },
});
