(() => {
  "use strict";
  const LOCATION_KEY = "cifracheck-weather-location";
  const CACHE_KEY = "cifracheck-weather-cache";
  const CACHE_TTL = 30 * 60 * 1000;
  const output = document.getElementById("home-weather-label");
  const cityInput = document.getElementById("settings-weather-city");
  const regionInput = document.getElementById("settings-weather-region");
  if (!output) return;

  const weatherNames = {
    0: "céu limpo", 1: "poucas nuvens", 2: "parcialmente nublado", 3: "nublado",
    45: "névoa", 48: "névoa", 51: "garoa", 53: "garoa", 55: "garoa",
    61: "chuva leve", 63: "chuva", 65: "chuva forte", 71: "neve", 73: "neve", 75: "neve",
    80: "pancadas", 81: "pancadas", 82: "pancadas fortes", 95: "trovoadas", 96: "trovoadas", 99: "trovoadas"
  };
  let location = { city: "Linhares", region: "ES", label: "Linhares - ES" };

  function readStored(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") || fallback;
    } catch (error) {
      console.warn("Configuração local de clima inválida:", error);
      return fallback;
    }
  }

  async function requestJson(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error("Clima indisponível.");
      return response.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  function showWeather(data) {
    if (!data || !data.label) {
      output.textContent = "Linhares - ES · clima local";
      return;
    }
    const temperature = data.temperature != null && Number.isFinite(Number(data.temperature)) ? " · " + Math.round(Number(data.temperature)) + "°" : "";
    const description = data.description ? " · " + data.description : "";
    output.textContent = data.label + temperature + description;
  }

  async function fetchWeather(forceGeocode) {
    const stored = readStored(LOCATION_KEY, null);
    if (stored && stored.city) location = stored;
    if (cityInput) cityInput.value = location.city || "Linhares";
    if (regionInput) regionInput.value = location.region || "ES";

    const cached = readStored(CACHE_KEY, null);
    const locationKey = location.lat != null && location.lon != null
      ? location.lat + "," + location.lon
      : location.city + "|" + location.region;
    const sameLocation = cached && cached.location === locationKey;
    if (!forceGeocode && sameLocation && Date.now() - cached.at < CACHE_TTL) {
      showWeather(cached.value);
      return;
    }

    try {
      let coordinates = location.lat != null && location.lon != null ? location : null;
      if (!coordinates) {
        const query = encodeURIComponent([location.city, location.region, "Brasil"].filter(Boolean).join(","));
        const result = await requestJson("https://geocoding-api.open-meteo.com/v1/search?name=" + query + "&count=1&language=pt&format=json");
        const place = result.results && result.results[0];
        if (!place) throw new Error("Cidade não encontrada.");
        coordinates = { lat: place.latitude, lon: place.longitude };
        location.label = [place.name, place.admin1 || location.region].filter(Boolean).join(", ");
      }
      const forecast = await requestJson("https://api.open-meteo.com/v1/forecast?latitude=" + encodeURIComponent(coordinates.lat) +
        "&longitude=" + encodeURIComponent(coordinates.lon) + "&current=temperature_2m,weather_code&timezone=auto");
      const current = forecast.current || {};
      const value = {
        label: location.label || [location.city, location.region].filter(Boolean).join(", "),
        temperature: Number(current.temperature_2m),
        description: weatherNames[current.weather_code] || "clima local"
      };
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        location: locationKey,
        at: Date.now(),
        value
      }));
      showWeather(value);
    } catch (error) {
      if (cached && cached.value) showWeather(cached.value);
      else showWeather({ label: location.label || [location.city, location.region].filter(Boolean).join(", "), description: "clima indisponível" });
    }
  }

  function saveCity() {
    location = {
      city: cityInput && cityInput.value.trim() || "Linhares",
      region: regionInput && regionInput.value.trim().toUpperCase() || "",
      label: [cityInput && cityInput.value.trim() || "Linhares", regionInput && regionInput.value.trim().toUpperCase()].filter(Boolean).join(" - ")
    };
    delete location.lat;
    delete location.lon;
    try {
      localStorage.setItem(LOCATION_KEY, JSON.stringify(location));
      localStorage.removeItem(CACHE_KEY);
    } catch (error) {
      console.warn("Não foi possível salvar a cidade do clima:", error);
    }
    fetchWeather(true);
  }

  const saveButton = document.getElementById("settings-weather-save");
  if (saveButton) saveButton.addEventListener("click", saveCity);
  const refreshButton = document.getElementById("home-weather-refresh");
  if (refreshButton) refreshButton.addEventListener("click", () => fetchWeather(true));
  const gpsButton = document.getElementById("settings-weather-gps");
  if (gpsButton) gpsButton.addEventListener("click", () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(position => {
      location = {
        city: "Minha localização",
        region: "",
        label: "Minha localização",
        lat: position.coords.latitude,
        lon: position.coords.longitude
      };
      try {
        localStorage.setItem(LOCATION_KEY, JSON.stringify(location));
        localStorage.removeItem(CACHE_KEY);
      } catch (error) {
        console.warn("Não foi possível salvar a localização do clima:", error);
      }
      fetchWeather(true);
    }, () => {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 });
  });
  fetchWeather(false);
})();
