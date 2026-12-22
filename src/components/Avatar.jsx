import { defineComponent, ref } from "vue";
import Icon from "./Icon.jsx";

/* User avatar. Shows the photo at /avatar.jpg (drop the file in public/), and
   falls back to an icon if it's missing or fails to load. Size + shape
   come from the `.avatar` class at each use site (home header vs profile head). */
export default defineComponent({
  name: "UserAvatar",
  setup() {
    const failed = ref(false);
    return () => (
      <span class="avatar">
        {failed.value ? (
          <Icon name="person" fill />
        ) : (
          <img src="/avatar.jpg" alt="" onError={() => (failed.value = true)} />
        )}
      </span>
    );
  },
});
