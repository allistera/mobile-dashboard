import { computed, defineComponent, ref, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { rooms } from "../data/rooms.js";
import { fetchStatesMap } from "../services/homeAssistant.js";
import { onStateChange } from "../services/haLive.js";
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

    const haStates = ref({});
    const loaded = ref(false);

    onMounted(() => {
      const refresh = async () => {
        try {
          const map = await fetchStatesMap();
          haStates.value = map;
        } catch {
          // ignore
        } finally {
          loaded.value = true;
        }
      };
      refresh();
      const timer = setInterval(refresh, 30000);
      // live push keeps the grid's status dots current between polls
      const unsubscribe = onStateChange((entityId, state) => {
        haStates.value[entityId] = state;
      });
      onUnmounted(() => {
        clearInterval(timer);
        unsubscribe();
      });
    });

    const isRoomActive = (roomObj) => {
      if (loaded.value && Object.keys(haStates.value).length > 0) {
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
      }
      // Design fallback seed
      return roomObj.on;
    };

    const activeRooms = computed(() => {
      return rooms.map((roomObj) => {
        const active = isRoomActive(roomObj);
        return {
          ...roomObj,
          on: active,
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
      <div class="swatch-particles">
        {[...Array(6)].map((_, i) => {
          const left = `${15 + i * 14 + (i % 2 === 0 ? 2 : -2)}%`;
          const size = `${4 + (i % 3) * 2.5}px`;
          const duration = `${7 + i * 2.5}s`;
          const delay = `${i * -1.8}s`;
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
