import { z } from "zod";
import { MAX_PAGE } from "../queries/bounds";

/** `?page=` of any paged list. One that is missing or cannot be a page is page 1. */
export const pageParam = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().max(MAX_PAGE))
  .catch(1);
