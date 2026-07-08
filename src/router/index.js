import { ref } from "vue";
import { createRouter, createWebHistory } from "vue-router";

import HomeView from "../views/HomeView.jsx";
import RoomsView from "../views/RoomsView.jsx";
import SecurityView from "../views/SecurityView.jsx";
import ProfileView from "../views/ProfileView.jsx";
import RoomDetailView from "../views/RoomDetailView.jsx";
import HubsView from "../views/HubsView.jsx";
import EventsView from "../views/EventsView.jsx";
import AutomationsView from "../views/AutomationsView.jsx";
import AutomationDetailView from "../views/AutomationDetailView.jsx";
import AutomationCreateView from "../views/AutomationCreateView.jsx";
import IntegrationsView from "../views/IntegrationsView.jsx";
import EnergyView from "../views/EnergyView.jsx";
import NotificationsView from "../views/NotificationsView.jsx";

/* `section` drives the bottom-nav highlight (so a room detail keeps "Rooms"
   lit and the hubs subpage keeps "Profile" lit). `depth` drives the slide
   direction: navigating to a deeper screen slides forward, back slides out. */
const routes = [
  { path: "/", name: "home", component: HomeView, meta: { section: "home", depth: 0 } },
  { path: "/rooms", name: "rooms", component: RoomsView, meta: { section: "rooms", depth: 0 } },
  {
    path: "/security",
    name: "security",
    component: SecurityView,
    meta: { section: "security", depth: 0 },
  },
  {
    path: "/profile",
    name: "profile",
    component: ProfileView,
    meta: { section: "profile", depth: 0 },
  },
  {
    path: "/rooms/:id",
    name: "room",
    component: RoomDetailView,
    meta: { section: "rooms", depth: 1, hideNav: true },
  },
  { path: "/hubs", name: "hubs", component: HubsView, meta: { section: "profile", depth: 1 } },
  {
    path: "/integrations",
    name: "integrations",
    component: IntegrationsView,
    meta: { section: "profile", depth: 1 },
  },
  {
    path: "/notifications",
    name: "notifications",
    component: NotificationsView,
    meta: { section: "profile", depth: 1 },
  },
  {
    path: "/energy",
    name: "energy",
    component: EnergyView,
    meta: { section: "profile", depth: 1 },
  },
  {
    path: "/events",
    name: "events",
    component: EventsView,
    meta: { section: "profile", depth: 1 },
  },
  {
    path: "/automations",
    name: "automations",
    component: AutomationsView,
    meta: { section: "profile", depth: 1 },
  },
  {
    path: "/automations/new",
    name: "automation-create",
    component: AutomationCreateView,
    meta: { section: "profile", depth: 2 },
  },
  {
    path: "/automations/:id",
    name: "automation",
    component: AutomationDetailView,
    meta: { section: "profile", depth: 2 },
  },
  { path: "/:pathMatch(.*)*", redirect: "/" },
];

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior() {
    return { top: 0 };
  },
});

/* Reactive transition name, read by <App>. Computed from the depth delta so
   the same CSS drives forward (slide in from the right) and back navigation. */
export const transitionName = ref("fade");

router.afterEach((to, from) => {
  const delta = (to.meta.depth ?? 0) - (from.meta.depth ?? 0);
  transitionName.value = delta > 0 ? "slide-forward" : delta < 0 ? "slide-back" : "fade";
});

export default router;
