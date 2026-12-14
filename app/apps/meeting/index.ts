import { type AppContext, type AppDefinition } from "../app-definition";
import { createMeetingWindow, MEETING_SURFACE_ID, MEETING_WINDOW_ID } from "./meeting-app";

const meetingApp: AppDefinition = {
  appId: "meeting",
  title: "Meeting",
  icon: "mic",
  launch: (ctx: AppContext) =>
    ctx.launchInProcessApp(MEETING_WINDOW_ID, MEETING_SURFACE_ID, (options) => createMeetingWindow(options)),
};

export default meetingApp;
