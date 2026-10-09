import type { APIRoute } from "astro";
import { relationsSmoke } from "../../../chat/relations.ts";
export const prerender = false;
export const POST: APIRoute = ({ request }) => relationsSmoke.approval(request);
