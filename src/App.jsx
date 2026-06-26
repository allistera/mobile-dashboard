import { defineComponent, h, Transition } from "vue";
import { RouterView, useRoute } from "vue-router";
import BottomNav from "./components/BottomNav.jsx";
import { transitionName } from "./router/index.js";

export default defineComponent({
  name: "App",
  setup() {
    const route = useRoute();

    return () => (
      <div class="phone">
        <div class="notch"></div>

        <div class="viewport">
          <RouterView>
            {{
              default: ({ Component }) => (
                <Transition name={transitionName.value}>
                  {Component ? h(Component, { key: route.fullPath }) : null}
                </Transition>
              ),
            }}
          </RouterView>
        </div>

        {!route.meta.hideNav && <BottomNav />}
      </div>
    );
  },
});
