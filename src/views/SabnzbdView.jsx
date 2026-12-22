import { defineComponent } from "vue";
import { sabnzbdConnection } from "../services/sabnzbd.js";
import ConnectionPage from "../components/ConnectionPage.jsx";

export default defineComponent({
  name: "SabnzbdView",
  setup() {
    return () => (
      <ConnectionPage
        id="screen-sabnzbd"
        title="SABnzbd"
        intro="Connect SABnzbd with the API key from its Config → General page."
        name="SABnzbd"
        urlPlaceholder="https://sabnzbd.example.com"
        tokenPlaceholder="SABnzbd API key"
        connection={sabnzbdConnection}
      />
    );
  },
});
