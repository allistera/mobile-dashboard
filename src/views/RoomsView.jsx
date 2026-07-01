import { computed, defineComponent } from "vue";
import { useRouter } from "vue-router";
import { useDashboardStore } from "../stores/dashboard.js";
import { rooms } from "../data/rooms.js";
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
    // "All" shows every room; "upstairs"/"downstairs" filter by the room's floor.
    const visibleRooms = computed(() =>
      store.roomFilter === "all"
        ? rooms
        : rooms.filter((room) => room.floor === store.roomFilter),
    );
    const activeCount = computed(() => visibleRooms.value.filter((room) => room.on).length);

    return () => (
      <section class="screen" id="screen-rooms">
        <div class="row-between" style="align-items:flex-start;padding-top:4px">
          <div>
            <div class="h1">Rooms</div>
            <div class="subtle" style="margin-top:2px">
              {visibleRooms.value.length} rooms · {activeCount.value} active
            </div>
          </div>
          <button type="button" class="iconbtn accent" aria-label="Add room">
            <Icon name="add" />
          </button>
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
                <span class="tag" style={`color:${room.tagColor}`}>
                  {room.tagText}
                </span>
                <div class="badge-ic" style={`color:${room.iconColor}`}>
                  <Icon name={room.icon} fill />
                </div>
              </div>
              <div class="body">
                <div class="row-between">
                  <div class="name">{room.name}</div>
                  <span class={["statusdot", room.on ? "on" : "off"]}></span>
                </div>
                <div class="stat">{room.gridStat}</div>
              </div>
            </button>
          ))}
        </div>
      </section>
    );
  },
});
