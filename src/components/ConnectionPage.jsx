import { defineComponent, ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { connectionPolicy } from "../data/hubsSpec.js";
import Icon from "./Icon.jsx";

const NBSP = "\u00A0"; // non-breaking space; reserves the eyebrow line height

/* Settings subpage that connects one integration: enter a URL + API token,
   verify them against the live server, then save. `connection` is the
   integration's { get, save, clear, verify } lifecycle (services/connection.js). */
export default defineComponent({
  name: "ConnectionPage",
  props: {
    title: { type: String, required: true },
    intro: { type: String, required: true },
    name: { type: String, required: true },
    urlPlaceholder: { type: String, default: "" },
    tokenPlaceholder: { type: String, default: "" },
    connection: { type: Object, required: true },
    // called after the saved connection is replaced or removed
    changed: { type: Function, default: () => {} },
  },
  setup(props) {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    const url = ref("");
    const token = ref("");
    const verifying = ref(false);
    const saved = ref(false);
    const error = ref("");
    const persist = ref(connectionPolicy.defaultCredentialStorage === "persistent");

    onMounted(() => {
      const stored = props.connection.get();
      if (stored) {
        url.value = stored.url;
        token.value = stored.token;
        persist.value = stored.persistent;
        saved.value = true;
      }
    });

    // Confirm the URL + token actually work before persisting them.
    const onSubmit = async (event) => {
      event.preventDefault();
      error.value = "";
      saved.value = false;

      const key = token.value.trim();
      if (!url.value.trim() || !key) {
        error.value = `Enter both a ${props.name} URL and an API token.`;
        return;
      }

      verifying.value = true;
      try {
        const verified = await props.connection.verify({ url: url.value, token: key });
        props.connection.save(verified, { persist: persist.value });
        url.value = verified.url;
        saved.value = true;
        props.changed();
      } catch (err) {
        // A failed fetch (bad URL, host down, CORS, mixed content) rejects as
        // a TypeError with no useful status, so give an actionable message.
        error.value =
          err instanceof TypeError
            ? `Could not reach ${props.name}. Check the URL is correct, reachable, and allows this origin (CORS).`
            : err.message;
      } finally {
        verifying.value = false;
      }
    };

    const onInput = (target) => (event) => {
      target.value = event.target.value;
      saved.value = false;
      error.value = "";
    };

    const disconnect = () => {
      props.connection.clear();
      url.value = "";
      token.value = "";
      persist.value = false;
      saved.value = false;
      error.value = "";
      props.changed();
    };

    return () => (
      <section class="subpage">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              {props.title}
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        <p class="subtle">{props.intro}</p>

        <form class="hub-form" onSubmit={onSubmit}>
          <label class="field">
            <span class="field-label">{props.name} URL</span>
            <input
              class="input"
              type="url"
              inputmode="url"
              autocomplete="off"
              placeholder={props.urlPlaceholder}
              value={url.value}
              onInput={onInput(url)}
            />
          </label>

          <label class="field">
            <span class="field-label">API Token</span>
            <input
              class="input"
              type="password"
              autocomplete="off"
              placeholder={props.tokenPlaceholder}
              value={token.value}
              onInput={onInput(token)}
            />
          </label>

          {connectionPolicy.allowPersistentCredentials && (
            <label class="check-row">
              <input
                type="checkbox"
                checked={persist.value}
                onChange={(event) => {
                  persist.value = event.target.checked;
                  saved.value = false;
                }}
              />
              <span>Keep me connected on this device</span>
            </label>
          )}

          <button type="submit" class="btn-primary" disabled={verifying.value}>
            <Icon name={verifying.value ? "sync" : "save"} fill class={{ spin: verifying.value }} />
            {verifying.value ? "Connecting…" : "Save"}
          </button>

          {error.value && (
            <div class="form-error" role="alert">
              <Icon name="error" fill />
              {error.value}
            </div>
          )}

          {saved.value && (
            <div class="save-note">
              <Icon name="check_circle" fill />
              Connected {persist.value ? "and saved on this device" : "for this session"}
            </div>
          )}

          {props.connection.get() && (
            <button type="button" class="btn-quiet" onClick={disconnect}>
              <Icon name="link_off" />
              Disconnect {props.name}
            </button>
          )}
        </form>
      </section>
    );
  },
});
