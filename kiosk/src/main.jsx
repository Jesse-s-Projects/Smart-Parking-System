// Creates the root React object and renders the kiosk component defined in Kiosk.jsx.

import { createRoot } from "react-dom/client";
import Kiosk from "./Kiosk.jsx";

createRoot(document.getElementById("root")).render(<Kiosk />);