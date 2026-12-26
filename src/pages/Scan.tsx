import { Scanner } from "../components/Scanner.tsx";

export default function Scan() {
  return (
    <main className="page">
      <h1>Check a message</h1>
      <Scanner shared />
    </main>
  );
}
