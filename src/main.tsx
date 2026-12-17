import { createRoot } from "react-dom/client";
import App from "./App";
import {
  QuickCaptureWindow,
  ReminderWindow,
} from "./components/layout/DesktopWindows";
import "./styles/tokens.css";
import "./styles/app.css";
const windowType = new URLSearchParams(window.location.search).get("window");
createRoot(document.getElementById("root")!).render(
  windowType === "capture" ? (
    <QuickCaptureWindow />
  ) : windowType === "reminder" ? (
    <ReminderWindow />
  ) : (
    <App />
  ),
);
