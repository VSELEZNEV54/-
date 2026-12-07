import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const image = z.object({
  src: z.string().startsWith("/assets/img/"),
  alt: z.string(),
  width: z.int().positive(),
  height: z.int().positive()
});

const textFields = {
  title: z.string().min(1),
  description: z.string().min(1)
};

export const collections = {
  articles: defineCollection({
    loader: glob({ pattern: "*.md", base: "./src/content/articles" }),
    schema: z.object({
      ...textFields,
      order: z.int().nonnegative(),
      seoTitle: z.string().min(1),
      category: z.string().min(1),
      cover: image,
      thumbnail: image,
      published: z.iso.date(),
      updated: z.iso.date().optional()
    })
  }),
  documents: defineCollection({
    loader: glob({ pattern: "*.md", base: "./src/content/documents" }),
    schema: z.object(textFields)
  })
};
