import { createCn } from "cn/config";

export const cn = createCn<"numeric">({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "display-xl",
            "display-xl-mobile",
            "display-lg",
            "display-lg-mobile",
            "headline-lg",
            "headline-lg-mobile",
            "headline-md",
            "title-lg",
            "title-md",
            "body-lg",
            "body-md",
            "body-sm",
            "label-lg",
            "label-md",
            "label-sm"
          ]
        }
      ],
      numeric: ["text-numeric"],
      rounded: [{ rounded: ["default", "btn"] }],
      shadow: [{ shadow: ["card", "elevated"] }]
    }
  }
});
