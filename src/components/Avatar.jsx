import { defineComponent, ref } from "vue";

/* User avatar. Shows the photo at /avatar.jpg (drop the file in public/), and
   falls back to the initials if it's missing or fails to load. Size + shape
   come from the `.avatar` class at each use site (home header vs profile head). */
export default defineComponent({
  name: "UserAvatar",
  props: {
    initials: { type: String, default: "AA" },
  },
  setup(props) {
    const failed = ref(false);
    return () => (
      <span class="avatar">
        {failed.value ? (
          props.initials
        ) : (
          <img src="/avatar.jpg" alt="" onError={() => (failed.value = true)} />
        )}
      </span>
    );
  },
});
