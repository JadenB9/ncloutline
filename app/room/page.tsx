import { RoomLoader } from "@/components/room/RoomLoader";

// /room/<code>. the site answers every one of those addresses with this page,
// and the page looks up which room it is.
export default function RoomPage() {
  return <RoomLoader />;
}
