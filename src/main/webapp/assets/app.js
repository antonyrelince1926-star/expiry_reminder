"use strict";

(() => {
    const toggle = document.querySelector("[data-theme-toggle]");
    const savedTheme = localStorage.getItem("expirybox-theme");
    if (savedTheme === "dark") document.body.classList.add("dark");

    if (toggle) {
        const sunIcon = toggle.querySelector("[data-theme-sun]");
        const moonIcon = toggle.querySelector("[data-theme-moon]");
        const updateThemeControl = () => {
            const isDark = document.body.classList.contains("dark");
            if (sunIcon) sunIcon.hidden = isDark;
            if (moonIcon) moonIcon.hidden = !isDark;
            toggle.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
            toggle.title = isDark ? "Switch to light theme" : "Switch to dark theme";
        };
        updateThemeControl();
        toggle.addEventListener("click", () => {
            document.body.classList.toggle("dark");
            updateThemeControl();
            localStorage.setItem(
                "expirybox-theme",
                document.body.classList.contains("dark") ? "dark" : "light"
            );
        });
    }

    document.querySelectorAll("form[data-confirm]").forEach((form) => {
        form.addEventListener("submit", (event) => {
            if (!window.confirm(form.dataset.confirm)) event.preventDefault();
        });
    });

})();
