const canvas = document.querySelector('#capsule-map');
const status = document.querySelector('#capsule-map-status');
const resetButton = document.querySelector('#capsule-map-reset');
const attribution = document.querySelector('#capsule-map-attribution');
const maplibre = window.maplibregl;

function showStatus(message) {
  status.textContent = message;
  status.hidden = false;
}

function cityPopup(city) {
  const content = document.createElement('div');
  content.className = 'capsule-map-popup';

  const name = document.createElement('strong');
  name.textContent = city.name;
  const dates = document.createElement('div');
  dates.className = 'capsule-city-dates';
  dates.addEventListener('wheel', (event) => event.stopPropagation());
  for (const date of city.dates) {
    const time = document.createElement('time');
    time.dateTime = date;
    time.textContent = date;
    dates.append(time);
  }
  content.append(name, dates);
  return content;
}

function initializeMap() {
  const cities = JSON.parse(canvas.dataset.cities);
  const bounds = new maplibre.LngLatBounds();
  for (const city of cities) {
    bounds.extend([city.lon, city.lat]);
  }

  canvas.hidden = false;
  const map = new maplibre.Map({
    container: canvas,
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: bounds.adjustAntiMeridian().getCenter(),
    zoom: 1.1,
    maxZoom: 12,
    scrollZoom: true,
    attributionControl: false,
    locale: {
      'NavigationControl.ZoomIn': '放大',
      'NavigationControl.ZoomOut': '缩小',
      'NavigationControl.ResetBearing': '重置朝向',
      'Popup.CloseButton': '关闭',
    },
  });

  let styleLoaded = false;
  map.on('error', () => {
    showStatus(styleLoaded
      ? '部分底图暂时无法加载，仍可查看城市和日期。'
      : '底图暂时无法加载，可展开下方城市列表。');
  });

  map.once('style.load', () => {
    map.setProjection({ type: 'globe' });
    styleLoaded = true;
    status.hidden = true;
    map.addControl(new maplibre.NavigationControl(), 'top-left');

    const popups = cities.map((city) => {
      const pin = document.createElement('div');
      pin.className = 'capsule-map-pin';
      pin.title = city.name;
      pin.setAttribute('aria-label', `查看${city.name}的到访日期`);
      const popup = new maplibre.Popup({ offset: 12, maxWidth: '240px' })
        .setDOMContent(cityPopup(city));
      new maplibre.Marker({ element: pin })
        .setLngLat([city.lon, city.lat])
        .setPopup(popup)
        .addTo(map);
      return popup;
    });

    resetButton.addEventListener('click', () => {
      popups.forEach((popup) => popup.remove());
      map.fitBounds(bounds, { padding: 38, maxZoom: 8, bearing: 0, pitch: 0, duration: 0 });
    });
    resetButton.hidden = false;
    attribution.hidden = false;
  });
}

try {
  initializeMap();
} catch {
  canvas.hidden = true;
  showStatus('地图暂时无法加载，可展开下方城市列表。');
}
