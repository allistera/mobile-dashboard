import { ref } from "vue";
import { createRouter, createWebHistory } from "vue-router";

/* Views are lazy route components so each screen ships as its own chunk —
   first paint only loads the view being visited. */
const HomeView = () => import("../views/HomeView.jsx");
const RoomsView = () => import("../views/RoomsView.jsx");
const SecurityView = () => import("../views/SecurityView.jsx");
const UnraidView = () => import("../views/UnraidView.jsx");
const ProfileView = () => import("../views/ProfileView.jsx");
const RoomDetailView = () => import("../views/RoomDetailView.jsx");
const HubsView = () => import("../views/HubsView.jsx");
const SabnzbdView = () => import("../views/SabnzbdView.jsx");
const SeerrView = () => import("../views/SeerrView.jsx");
const EventsView = () => import("../views/EventsView.jsx");
const AutomationsView = () => import("../views/AutomationsView.jsx");
const AutomationDetailView = () => import("../views/AutomationDetailView.jsx");
const AutomationCreateView = () => import("../views/AutomationCreateView.jsx");
const NotificationsView = () => import("../views/NotificationsView.jsx");

/* `section` drives the bottom-nav highlight (so a room detail keeps "Rooms"
   lit). Profile and its subpages open from the Home avatar, so no
   tab is lit. `depth` drives the slide direction: navigating to a deeper screen slides forward, back slides out. */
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
    path: "/unraid",
    name: "unraid",
    component: UnraidView,
    meta: { section: "unraid", depth: 0 },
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
    path: "/integrations/seerr",
    name: "seerr",
    component: SeerrView,
    meta: { section: "profile", depth: 1 },
  },
  {
    path: "/integrations/sabnzbd",
    name: "sabnzbd",
    component: SabnzbdView,
    meta: { section: "profile", depth: 1 },
  },
  {
    path: "/notifications",
    name: "notifications",
    component: NotificationsView,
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
  // Screens scroll inside `.screen` / `.subpage` / `.detail-scroll` (not
  // window), and keyed route mounts start at scrollTop 0 automatically.
});

/* Reactive transition name, read by <App>. Computed from the depth delta so
   the same CSS drives forward (slide in from the right) and back navigation. */
export const transitionName = ref("fade");

router.afterEach((to, from) => {
  const delta = (to.meta.depth ?? 0) - (from.meta.depth ?? 0);
  transitionName.value = delta > 0 ? "slide-forward" : delta < 0 ? "slide-back" : "fade";
});

export default router;
