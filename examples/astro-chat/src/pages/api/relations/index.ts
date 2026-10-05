import type { APIRoute } from "astro";
import { relationsSmoke } from "../../../chat/relations.ts";
export const prerender = false;
export const GET: APIRoute = ({ request }) => relationsSmoke.state(request);
