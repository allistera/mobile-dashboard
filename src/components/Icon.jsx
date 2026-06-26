import { defineComponent } from "vue";

/* Material Symbols Rounded glyph. `name` is the ligature text; `fill` flips
   the filled variation axis (matches the original `<span class="mi fill">`). */
export default defineComponent({
  name: "AppIcon",
  props: {
    name: { type: String, required: true },
    fill: { type: Boolean, default: false },
  },
  setup(props) {
    return () => <span class={["mi", { fill: props.fill }]}>{props.name}</span>;
  },
});
