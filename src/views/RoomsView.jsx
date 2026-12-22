import { computed, defineComponent, shallowRef } from "vue";
import { useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { rooms } from "../data/rooms.js";
import { useRoomStates } from "../composables/useRoomStates.js";
import Icon from "../components/Icon.jsx";

const filters = [
  { id: "all", label: "All" },
  { id: "upstairs", label: "Upstairs" },
  { id: "downstairs", label: "Downstairs" },
];

export default defineComponent({
  name: "RoomsView",
  setup() {
    const store = useDashboardStore();
    const router = useRouter();

    const entities = rooms
      .flatMap((room) => [
        room.primaryLight,
        ...room.secondaryLights,
        room.mediaPlayer,
        room.climate,
      ])
      .filter(Boolean);
    const haStates = shallowRef(null);
    useRoomStates(
      entities,
      (map) => {
        if (!map) return;
        const entries = entities.filter((id) => map[id]).map((id) => [id, map[id]]);
        haStates.value = entries.length ? Object.fromEntries(entries) : null;
      },
      (id, state) => {
        haStates.value = { ...haStates.value, [id]: state };
      },
    );

    const isRoomActive = (roomObj) => {
      if (!haStates.value) return false; // nothing read yet
      // 1. Check primary light
      if (roomObj.primaryLight && haStates.value[roomObj.primaryLight]?.state === "on") {
        return true;
      }
      // 2. Check secondary lights
      if (roomObj.secondaryLights && roomObj.secondaryLights.length > 0) {
        for (const light of roomObj.secondaryLights) {
          if (haStates.value[light]?.state === "on") {
            return true;
          }
        }
      }
      // 3. Check media player
      if (roomObj.mediaPlayer && haStates.value[roomObj.mediaPlayer]?.state === "playing") {
        return true;
      }
      // 4. Check climate HVAC action — hvac_action reports what the unit is
      // doing right now; the entity state is just the set mode (a thermostat
      // left in "heat" mode all winter isn't "active" while idle).
      if (roomObj.climate) {
        const hvacAction = haStates.value[roomObj.climate]?.attributes?.hvac_action;
        if (hvacAction === "heating" || hvacAction === "cooling" || hvacAction === "drying") {
          return true;
        }
      }
      return false;
    };

    const activeRooms = computed(() => {
      return rooms.map((roomObj) => {
        const active = isRoomActive(roomObj);
        return {
          ...roomObj,
          on: active,
          // lit rooms get the deep-accent icon; quiet rooms the neutral text colour
          iconColor: active ? "var(--accent-deep)" : "var(--text)",
        };
      });
    });

    // "All" shows every room; "upstairs"/"downstairs" filter by the room's floor.
    const visibleRooms = computed(() =>
      store.roomFilter === "all"
        ? activeRooms.value
        : activeRooms.value.filter((room) => room.floor === store.roomFilter),
    );
    const activeCount = computed(() => activeRooms.value.filter((room) => room.on).length);

    const renderParticles = () => (
      <div class="swatch-particles" aria-hidden="true">
        {[...Array(3)].map((_, i) => {
          const left = `${22 + i * 26 + (i % 2 === 0 ? 2 : -2)}%`;
          const size = `${4 + (i % 3) * 2.5}px`;
          const duration = `${7 + i * 2.5}s`;
          const delay = `${i * -2.3}s`;
          const drift = `${(i % 2 === 0 ? 1 : -1) * (8 + i * 4)}px`;
          return (
            <span
              key={i}
              class="swatch-particle"
              style={{
                left,
                width: size,
                height: size,
                animationDuration: duration,
                animationDelay: delay,
                "--drift-x": drift,
              }}
            />
          );
        })}
      </div>
    );

    return () => (
      <section class="screen" id="screen-rooms">
        <div style="padding-top:4px">
          <div class="h1">Rooms</div>
          <div class="subtle" style="margin-top:2px">
            {visibleRooms.value.length} rooms · {activeCount.value} active
          </div>
        </div>

        <div class="chiprow">
          {filters.map((filter) => (
            <button
              key={filter.id}
              type="button"
              class={["chip", "pill", { active: store.roomFilter === filter.id }]}
              onClick={() => store.setRoomFilter(filter.id)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <div class="rooms">
          {visibleRooms.value.map((room) => (
            <button
              key={room.id}
              type="button"
              class="roomcard"
              onClick={() => router.push(`/rooms/${room.id}`)}
            >
              <div class="photo" style={room.photo}>
                {room.on && renderParticles()}
                <div class="badge-ic" style={`color:${room.iconColor}`}>
                  <Icon name={room.icon} fill />
                </div>
              </div>
              <div class="body">
                <div class="row-between">
                  <div class="name">{room.name}</div>
                  <span class={["statusdot", room.on ? "on" : "off"]}></span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
    );
  },
});
