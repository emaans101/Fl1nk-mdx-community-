"use strict";

// runs before the page is drawn so the chosen theme does not flash
document.documentElement.dataset.theme = localStorage.getItem("fl1nk-theme") ||
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
