import { defineComponent } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import Icon from "../components/Icon.jsx";

const NBSP = "\u00A0"; // non-breaking space; reserves the eyebrow line height

export default defineComponent({
  name: "HubsView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    return () => (
      <section class="subpage" id="screen-hubs">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Connected hubs
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>
      </section>
    );
  },
});
