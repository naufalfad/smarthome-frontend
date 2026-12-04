import React, { useState, useEffect } from 'react';
import {
  Cpu,
  Trash2,
  X,
  Compass,
  MapPin,
  Radio,
  Sliders,
  Power,
  Lock,
  Unlock,
  AlertTriangle,
  RotateCw,
  Info,
  CheckCircle2,
  Sparkles,
  Maximize2,
  Wind,
  Thermometer,
  Activity,
  Lightbulb,
  Server,
  Wifi,
  Clock,
  Video,
} from 'lucide-react';
import { IoTDevice, DeviceCapability } from '../../types/device';
import { Room } from '../../types/floor-plan';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { getDeviceIconComponent } from './DeviceLibraryPanel';
import { getDeviceVisualTheme } from '../../utils/device-visual';
import { deviceApi } from '../../services/device.api';
import { LiveVideoStreamPlayer } from './LiveVideoStreamPlayer';

interface DeviceInspectorPanelProps {
  device: IoTDevice | null;
  rooms: Room[];
  onUpdateDevice: (id: string, updates: Partial<IoTDevice>) => Promise<void>;
  onControlDevice?: (id: string, action: string, payload?: any) => Promise<void>;
  onDeleteDevice: (id: string) => Promise<void>;
  onClose: () => void;
}

export const DeviceInspectorPanel: React.FC<DeviceInspectorPanelProps> = ({
  device,
  rooms,
  onUpdateDevice,
  onControlDevice,
  onDeleteDevice,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [manualRoomName, setManualRoomName] = useState('');
  const [iconSize, setIconSize] = useState<number>(48);
  const [rotation, setRotation] = useState<number>(0);
  const [integrationStatus, setIntegrationStatus] = useState<string>('UNCONFIGURED');
  const [status, setStatus] = useState<string>('OFFLINE');
  const [capabilities, setCapabilities] = useState<DeviceCapability[]>([]);
  const [config, setConfig] = useState<Record<string, any>>({});
  const [providerType, setProviderType] = useState<string>('VIRTUAL');
  const [controlMode, setControlMode] = useState<'DIRECT' | 'POWER_PROXY'>('DIRECT');
  const [providerConfig, setProviderConfig] = useState<Record<string, any>>({});
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [isSavingProvider, setIsSavingProvider] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'general' | 'controls' | 'integration'>('general');
  const prevDeviceIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (device) {
      const isNewDevice = prevDeviceIdRef.current !== device.id;
      prevDeviceIdRef.current = device.id;

      if (isNewDevice) {
        setName(device.name || '');
        setManualRoomName(device.manualRoomName || '');
        setIconSize(device.iconWidth || 48);
        setRotation(device.rotation || 0);
        setProviderType(device.providerType || 'VIRTUAL');
        const pCfg = (device.providerConfig as Record<string, any>) || {};
        setControlMode(pCfg.controlMode === 'POWER_PROXY' ? 'POWER_PROXY' : 'DIRECT');
        setProviderConfig(pCfg);
        setTestResult(null);
      }
      setIntegrationStatus(device.integrationStatus || 'UNCONFIGURED');
      setStatus(device.status || 'OFFLINE');

      const existingConfig = (device.configuration as Record<string, any>) || {};
      const defaultCfg = (device.catalogItem?.defaultConfiguration as Record<string, any>) || {};
      setConfig({ ...defaultCfg, ...existingConfig });

      // Resolve capabilities on device change
      if (isNewDevice) {
        if (device.catalogItem?.capabilities && Array.isArray(device.catalogItem.capabilities)) {
          setCapabilities(device.catalogItem.capabilities as unknown as DeviceCapability[]);
        } else {
          deviceApi
            .getCapabilities(device.type)
            .then((caps) => setCapabilities(caps))
            .catch((err) => console.warn('Failed to fetch capabilities for', device.type, err));
        }
      }
    }
  }, [device]);

  if (!device) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 text-center text-slate-400">
        <Cpu className="w-10 h-10 mb-2 stroke-1 text-slate-300" />
        <p className="text-xs font-semibold text-slate-500">Tidak ada perangkat yang dipilih</p>
        <p className="text-[11px] text-slate-400 mt-1 max-w-[200px]">
          Klik salah satu ikon perangkat pada denah untuk melihat konfigurasi dan statusnya.
        </p>
      </div>
    );
  }

  const catalogItem = device.catalogItem;
  const iconName = catalogItem?.icon || device.type;
  const IconComponent = getDeviceIconComponent(iconName);
  const itemColor = catalogItem?.color || '#8B5CF6';
  const isSensor = catalogItem?.category === 'SENSORS' || catalogItem?.category === 'MONITORING';
  const theme = getDeviceVisualTheme(device);

  const isVisualDevice =
    catalogItem?.category === 'VISUAL' ||
    device.type === 'OUTDOOR_CAMERA' ||
    device.type === 'INDOOR_CAMERA' ||
    device.type === 'VIDEO_DOORBELL' ||
    device.type === 'SMART_DISPLAY_HUB' ||
    device.type.includes('CAMERA');

  const handleSave = async (fieldsToUpdate: Partial<IoTDevice>) => {
    try {
      setIsSaving(true);
      await onUpdateDevice(device.id, fieldsToUpdate);
    } catch (err) {
      console.error('Failed to update device:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateConfigProperty = async (property: string, value: any) => {
    const prevConfig = config;
    const prevStatus = status;
    const updatedConfig = { ...config, [property]: value };
    setConfig(updatedConfig);

    // Derived high-level status synchronization
    let nextStatus = status;
    if (property === 'power') {
      nextStatus = value ? 'ON' : 'OFF';
      setStatus(nextStatus);
    } else if (property === 'lockState') {
      nextStatus = value;
      setStatus(nextStatus);
    }

    try {
      setIsSaving(true);
      // Pure 2D/3D visual layout properties don't trigger hardware commands
      if (property === 'labelPosition' || property === 'elevation') {
        await onUpdateDevice(device.id, {
          configuration: updatedConfig,
        });
        return;
      }

      // Route real hardware/IoT controls through standardized Command Execution (Phase 6 Provider Layer)
      let action = 'SET_CONFIG';
      if (property === 'power') {
        action = 'SET_POWER';
      } else if (property === 'lockState') {
        action = value === 'LOCKED' ? 'LOCK' : 'UNLOCK';
      } else if (property === 'brightness') {
        action = 'SET_BRIGHTNESS';
      } else if (property === 'targetTemperature') {
        action = 'SET_TEMPERATURE';
      }

      if (onControlDevice) {
        await onControlDevice(device.id, action, { [property]: value });
      } else {
        await deviceApi.controlDevice(device.id, {
          action,
          payload: { [property]: value },
        });
      }
    } catch (err: any) {
      // Revert optimistic UI state if hardware command failed
      setConfig(prevConfig);
      setStatus(prevStatus);
      alert(`Gagal mengirim perintah ke perangkat: ${err.message || 'Kesalahan komunikasi'}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-white border-l border-slate-200">
      {/* Header */}
      <div className="p-3.5 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs"
            style={{
              backgroundColor: `${itemColor}18`,
              color: itemColor,
            }}
          >
            <IconComponent className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-[#181829] leading-tight truncate max-w-[150px]">
              {catalogItem?.name || device.name}
            </h3>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[10px] font-mono text-purple-700 font-bold uppercase">
                {catalogItem?.category || device.type}
              </span>
              <span
                className="text-[9.5px] font-bold px-1.5 py-0.2 rounded-full border flex items-center gap-1 shrink-0"
                style={{
                  backgroundColor: `${theme.primaryColor}18`,
                  color: theme.primaryColor,
                  borderColor: `${theme.primaryColor}40`,
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: theme.primaryColor }} />
                {theme.statusText}
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
          title="Tutup Panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Bar */}
      <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/70">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70">
          {[
            { id: 'general' as const, label: 'Umum & Posisi', icon: Compass },
            { id: 'controls' as const, label: 'Kontrol', icon: Sliders },
            { id: 'integration' as const, label: 'Integrasi IoT', icon: Server },
          ].map((tab) => {
            const TabIcon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white text-purple-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <TabIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === 'general' && (
          <>
            {/* Visual Live Stream Preview (for Cameras & Doorbell) */}
            {isVisualDevice && (
          <div className="space-y-2 p-3 rounded-2xl bg-slate-950 border border-slate-800 shadow-md">
            <div className="flex items-center justify-between text-xs font-bold text-white mb-1">
              <div className="flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5 text-emerald-400" />
                <span className="tracking-wide">Live Stream Feed</span>
              </div>
              <span className="text-[9px] font-mono text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                STREAMING
              </span>
            </div>
            <LiveVideoStreamPlayer
              device={{
                ...device,
                configuration: config,
                status,
              }}
              compact={true}
              onControlDevice={async (_id, action, payload) => {
                if (action === 'SET_CONFIG' && payload) {
                  const key = Object.keys(payload)[0];
                  const val = Object.values(payload)[0];
                  await handleUpdateConfigProperty(key, val);
                }
              }}
            />
          </div>
        )}

        {/* Device Name */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-bold text-slate-700">Nama Perangkat</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => handleSave({ name })}
            placeholder="cth. Lampu Meja Belajar"
            className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-purple-500 focus:bg-white transition-colors font-medium text-[#181829]"
          />
        </div>

        {/* Icon Display Size */}
        <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-bold text-[#181829]">
            <div className="flex items-center gap-1.5">
              <Maximize2 className="w-3.5 h-3.5 text-purple-600" />
              <span>Ukuran Tampilan Ikon</span>
            </div>
            <span className="text-[11px] font-mono font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-lg">
              {iconSize}px
            </span>
          </div>

          <p className="text-[11px] text-[#71758E]">
            Atur ukuran ikon pada denah. Aspect ratio 1:1 terkunci (28px – 120px).
          </p>

          <input
            type="range"
            min={28}
            max={120}
            step={2}
            value={iconSize}
            onChange={(e) => {
              const val = Number(e.target.value);
              setIconSize(val);
              handleSave({ iconWidth: val, iconHeight: val });
            }}
            className="w-full accent-purple-600 cursor-pointer"
          />

          <div className="flex items-center justify-between gap-1 pt-1">
            {[
              { label: 'Kecil', size: 36 },
              { label: 'Normal', size: 48 },
              { label: 'Besar', size: 64 },
              { label: 'Ekstra', size: 84 },
            ].map((preset) => (
              <button
                key={preset.size}
                type="button"
                onClick={() => {
                  setIconSize(preset.size);
                  handleSave({ iconWidth: preset.size, iconHeight: preset.size });
                }}
                className={`flex-1 py-1 px-1.5 rounded-lg text-[10px] font-bold transition-all ${
                  iconSize === preset.size
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {preset.label} ({preset.size})
              </button>
            ))}
          </div>
        </div>

        {/* Label Position & Orientation on CAD Canvas */}
        <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-bold text-[#181829]">
            <div className="flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-purple-600" />
              <span>Arah Label di Denah</span>
            </div>
            <span className="text-[10px] font-mono font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-md uppercase">
              {config.labelPosition || 'bottom'}
            </span>
          </div>

          <p className="text-[11px] text-[#71758E]">
            Atur arah badge teks agar tidak bertubrukan dengan perangkat lain di sekitarnya.
          </p>

          <div className="grid grid-cols-5 gap-1 pt-1">
            {[
              { id: 'bottom', label: 'Bawah' },
              { id: 'top', label: 'Atas' },
              { id: 'left', label: 'Kiri' },
              { id: 'right', label: 'Kanan' },
              { id: 'hidden', label: 'Sembunyi' },
            ].map((pos) => {
              const currentPos = config.labelPosition || 'bottom';
              return (
                <button
                  key={pos.id}
                  type="button"
                  onClick={() => handleUpdateConfigProperty('labelPosition', pos.id)}
                  className={`py-1 px-1 rounded-lg text-[10px] font-bold transition-all text-center ${
                    currentPos === pos.id
                      ? 'bg-purple-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {pos.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Spatial Orientation & Rotation (0° - 360°) */}
        <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-bold text-[#181829]">
            <div className="flex items-center gap-1.5">
              <RotateCw className="w-3.5 h-3.5 text-purple-600" />
              <span>Rotasi & Arah Hadap (3D & 2D)</span>
            </div>
            <span className="text-[11px] font-mono font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-md">
              {Math.round(rotation)}°
            </span>
          </div>

          <p className="text-[11px] text-[#71758E]">
            Arah hadap unit (cth. hembusan angin AC, sorotan lensa CCTV, arah gagang kunci pintu).
          </p>

          <input
            type="range"
            min={0}
            max={360}
            step={5}
            value={rotation}
            onChange={(e) => {
              const val = Number(e.target.value);
              setRotation(val);
              handleSave({ rotation: val });
            }}
            className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
          />

          <div className="grid grid-cols-4 gap-1 pt-1">
            {[
              { label: '0° Atas', val: 0 },
              { label: '90° Kanan', val: 90 },
              { label: '180° Bawah', val: 180 },
              { label: '270° Kiri', val: 270 },
            ].map((deg) => (
              <button
                key={deg.val}
                type="button"
                onClick={() => {
                  setRotation(deg.val);
                  handleSave({ rotation: deg.val });
                }}
                className={`py-1 px-1 rounded-lg text-[10px] font-bold transition-all text-center ${
                  rotation === deg.val
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {deg.label}
              </button>
            ))}
          </div>
        </div>

        {/* Spatial Elevation (Height from floor in 3D) */}
        <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-bold text-[#181829]">
            <div className="flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-purple-600" />
              <span>Ketinggian Pemasangan (3D Twin)</span>
            </div>
            <span className="text-[11px] font-mono font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-md">
              {config.elevation !== undefined ? `${Number(config.elevation).toFixed(2)}m` : 'Default'}
            </span>
          </div>

          <p className="text-[11px] text-[#71758E]">
            Ketinggian fisik penempatan unit dari permukaan lantai (elevasi sumbu Y).
          </p>

          <div className="grid grid-cols-4 gap-1 pt-1">
            {[
              { label: 'Plafon (2.9m)', h: 2.9 },
              { label: 'Atas (2.1m)', h: 2.1 },
              { label: 'Saklar (1.2m)', h: 1.2 },
              { label: 'Pintu (1.0m)', h: 1.0 },
            ].map((pres) => (
              <button
                key={pres.h}
                type="button"
                onClick={() => handleUpdateConfigProperty('elevation', pres.h)}
                className={`py-1 px-1 rounded-lg text-[10px] font-bold transition-all text-center ${
                  config.elevation === pres.h
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {pres.label}
              </button>
            ))}
          </div>
        </div>
          </>
        )}

        {/* TAB 3: INTEGRASI IOT */}
        {activeTab === 'integration' && (
          <div className="space-y-2.5 p-3 rounded-xl bg-purple-50/50 border border-purple-200/80">
          <div className="flex items-center justify-between text-xs font-bold text-[#181829]">
            <div className="flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-purple-600" />
              <span>Koneksi Hardware & Integrasi IoT</span>
            </div>
            <span className="text-[10px] font-mono font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-md">
              {providerType}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2 rounded-lg bg-white border border-purple-100 flex flex-col justify-between">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Status</span>
              <div className="flex items-center gap-1.5 mt-0.5 font-bold text-emerald-600">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>{device.connectionStatus || 'ONLINE'}</span>
              </div>
            </div>

            <div className="p-2 rounded-lg bg-white border border-purple-100 flex flex-col justify-between">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Sumber</span>
              <div className="mt-0.5 font-mono font-bold text-purple-800 text-[11px]">
                {providerType === 'VIRTUAL' ? 'SIMULATION' : 'HARDWARE'}
              </div>
            </div>
          </div>

          {/* Mode Kontrol Alat (Direct vs Smart Plug Proxy) */}
          <div className="space-y-1">
            <label className="text-[10.5px] font-bold text-slate-600 block">
              Mode Kontrol Perangkat
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setControlMode('DIRECT')}
                className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold border transition-all cursor-pointer ${
                  controlMode === 'DIRECT'
                    ? 'bg-purple-600 text-white border-purple-700 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Smart IoT Asli
              </button>
              <button
                type="button"
                onClick={() => setControlMode('POWER_PROXY')}
                className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold border transition-all cursor-pointer ${
                  controlMode === 'POWER_PROXY'
                    ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
                title="Untuk alat jadul (seperti AC lama/kipas biasa) yang dikontrol lewat Smart Plug Wi-Fi"
              >
                🔌 Via Smart Plug
              </button>
            </div>
            {controlMode === 'POWER_PROXY' && (
              <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 leading-snug">
                Mode <strong>Smart Plug Proxy</strong>: Ikon perangkat ini tetap tampil di denah, namun perintah ON/OFF diteruskan ke colokan pintar (suhu/fitur tambahan dinonaktifkan).
              </p>
            )}
          </div>

          {/* Pilihan Provider */}
          <div className="space-y-1">
            <label className="text-[10.5px] font-bold text-slate-600 block">
              Protokol / Ekosistem IoT
            </label>
            <select
              value={providerType}
              onChange={(e) => {
                setProviderType(e.target.value);
                setTestResult(null);
              }}
              className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-purple-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
            >
              <option value="VIRTUAL">VIRTUAL (Simulator Bawaan)</option>
              <option value="MQTT">MQTT Broker (Mosquitto / ESP32 / Tasmota)</option>
              <option value="HOME_ASSISTANT">Home Assistant (Tuya / Bardi / Zigbee)</option>
              <option value="HTTP_WEBHOOK">HTTP / REST Webhook (Shelly / Tasmota)</option>
            </select>
          </div>

          {/* Dynamic Form: MQTT */}
          {providerType === 'MQTT' && (
            <div className="space-y-2 pt-1 border-t border-purple-200/60">
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  MQTT Broker URL
                </label>
                <input
                  type="text"
                  placeholder="mqtt://127.0.0.1:1883"
                  value={providerConfig.brokerUrl || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, brokerUrl: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                    Username MQTT
                  </label>
                  <input
                    type="text"
                    placeholder="mqtt_user"
                    value={providerConfig.username || ''}
                    onChange={(e) =>
                      setProviderConfig((prev) => ({ ...prev, username: e.target.value }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                    Password MQTT
                  </label>
                  <input
                    type="password"
                    placeholder="••••••"
                    value={providerConfig.password || ''}
                    onChange={(e) =>
                      setProviderConfig((prev) => ({ ...prev, password: e.target.value }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Command Topic (Publish Perintah)
                </label>
                <input
                  type="text"
                  placeholder="smarthome/kamar1/ac/set"
                  value={providerConfig.commandTopic || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, commandTopic: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  State Topic (Subscribe Status Real-Time)
                </label>
                <input
                  type="text"
                  placeholder="smarthome/kamar1/ac/state"
                  value={providerConfig.stateTopic || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, stateTopic: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Availability / LWT Topic (Deteksi Mati Listrik / Offline)
                </label>
                <input
                  type="text"
                  placeholder="homeassistant/status"
                  value={providerConfig.availabilityTopic || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, availabilityTopic: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
                <span className="text-[9.5px] text-slate-400 block mt-0.5">
                  Isi <code className="font-mono text-slate-500">homeassistant/status</code> agar jika VM Home Assistant mati, perangkat ikut terdeteksi Terputus.
                </span>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Format Payload
                </label>
                <select
                  value={providerConfig.payloadFormat || 'JSON'}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, payloadFormat: e.target.value }))
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono"
                >
                  <option value="JSON">JSON ({"{\"state\":\"ON\",\"power\":true}"})</option>
                  <option value="RAW">RAW String (ON / OFF / LOCK / UNLOCK)</option>
                </select>
              </div>
            </div>
          )}

          {/* Dynamic Form: HOME_ASSISTANT */}
          {providerType === 'HOME_ASSISTANT' && (
            <div className="space-y-2 pt-1 border-t border-purple-200/60">
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Home Assistant URL
                </label>
                <input
                  type="text"
                  placeholder="http://192.168.1.50:8123"
                  value={providerConfig.baseUrl || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, baseUrl: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  {controlMode === 'POWER_PROXY'
                    ? 'Entity ID Smart Plug (contoh: switch.plug_ac)'
                    : 'Entity ID Perangkat (contoh: climate.ac_kamar)'}
                </label>
                <input
                  type="text"
                  placeholder={
                    controlMode === 'POWER_PROXY'
                      ? 'switch.smart_plug_ac_kamar'
                      : 'climate.ac_kamar'
                  }
                  value={providerConfig.entityId || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, entityId: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Long-Lived Access Token
                </label>
                <input
                  type="password"
                  placeholder="eyJhbGciOiJIUzI1NiIs..."
                  value={providerConfig.accessToken || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, accessToken: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
            </div>
          )}

          {/* Dynamic Form: HTTP_WEBHOOK */}
          {providerType === 'HTTP_WEBHOOK' && (
            <div className="space-y-2 pt-1 border-t border-purple-200/60">
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  URL Turn ON ({controlMode === 'POWER_PROXY' ? 'Smart Plug ON' : 'Nyalakan'})
                </label>
                <input
                  type="text"
                  placeholder="http://192.168.1.77/cm?cmnd=Power%20On"
                  value={providerConfig.turnOnUrl || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, turnOnUrl: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  URL Turn OFF ({controlMode === 'POWER_PROXY' ? 'Smart Plug OFF' : 'Matikan'})
                </label>
                <input
                  type="text"
                  placeholder="http://192.168.1.77/cm?cmnd=Power%20Off"
                  value={providerConfig.turnOffUrl || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, turnOffUrl: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                    Method
                  </label>
                  <select
                    value={providerConfig.method || 'POST'}
                    onChange={(e) =>
                      setProviderConfig((prev) => ({ ...prev, method: e.target.value }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono"
                  >
                    <option value="POST">POST</option>
                    <option value="GET">GET</option>
                    <option value="PUT">PUT</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                    Status JSON Key
                  </label>
                  <input
                    type="text"
                    placeholder="data.relay_state"
                    value={providerConfig.statusPath || ''}
                    onChange={(e) =>
                      setProviderConfig((prev) => ({ ...prev, statusPath: e.target.value }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Status URL (Opsional untuk cek live state)
                </label>
                <input
                  type="text"
                  placeholder="http://192.168.1.77/status"
                  value={providerConfig.statusUrl || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, statusUrl: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
            </div>
          )}

          {/* CCTV / Visual Live Stream Source Configuration */}
          {isVisualDevice && (
            <div className="space-y-2 pt-2 border-t border-purple-200/60">
              <div className="flex items-center justify-between">
                <label className="text-[10.5px] font-bold text-slate-700 flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-blue-600" />
                  <span>Sumber Video / Live Stream CCTV</span>
                </label>
                <span className="text-[9px] font-mono font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                  {providerConfig.streamUrl === 'webcam://local'
                    ? 'Webcam'
                    : providerConfig.streamUrl
                    ? providerConfig.streamFormat || 'AUTO'
                    : 'Simulator'}
                </span>
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setProviderConfig((prev) => ({
                      ...prev,
                      streamUrl: '',
                      streamFormat: 'AUTO',
                    }))
                  }
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                    !providerConfig.streamUrl
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Simulator CCTV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setProviderConfig((prev) => ({
                      ...prev,
                      streamUrl: 'webcam://local',
                      streamFormat: 'WEBCAM',
                    }))
                  }
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                    providerConfig.streamUrl === 'webcam://local'
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Webcam Laptop
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setProviderConfig((prev) => ({
                      ...prev,
                      streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
                      streamFormat: 'VIDEO',
                    }))
                  }
                  className="px-2 py-1 rounded-lg text-[10px] font-bold border bg-white text-slate-600 border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  Sample Video MP4
                </button>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Stream URL (MJPEG / MP4 / go2rtc / Webcam)
                </label>
                <input
                  type="text"
                  placeholder="http://192.168.1.50:8080/video atau webcam://local"
                  value={providerConfig.streamUrl || ''}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, streamUrl: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                  Format Stream
                </label>
                <select
                  value={providerConfig.streamFormat || 'AUTO'}
                  onChange={(e) =>
                    setProviderConfig((prev) => ({ ...prev, streamFormat: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono"
                >
                  <option value="AUTO">Auto Deteksi</option>
                  <option value="WEBCAM">Webcam Lokal (Browser)</option>
                  <option value="VIDEO">Video MP4 / WebM</option>
                  <option value="MJPEG">MJPEG Live Stream (IP Webcam / ESP32-CAM)</option>
                  <option value="IFRAME">WebRTC / Embed Iframe (go2rtc / MediaMTX)</option>
                </select>
              </div>
            </div>
          )}

          {/* Supported Features Checklist (Disable / Gray out unsupported hardware features) */}
          {providerType !== 'VIRTUAL' && controlMode !== 'POWER_PROXY' && capabilities.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-purple-200/60">
              <label className="text-[10.5px] font-bold text-slate-600 block">
                Fitur Didukung Perangkat IoT Ini:
              </label>
              <div className="flex flex-wrap gap-1.5">
                {capabilities.map((cap) => {
                  const list: string[] | undefined = providerConfig.supportedFeatures;
                  const isSupported = !Array.isArray(list) || list.includes(cap.property);
                  return (
                    <button
                      key={cap.property}
                      type="button"
                      onClick={() => {
                        const baseList = Array.isArray(list)
                          ? list
                          : capabilities.map((c) => c.property);
                        const nextList = isSupported
                          ? baseList.filter((p) => p !== cap.property)
                          : [...baseList, cap.property];
                        setProviderConfig((prev) => ({ ...prev, supportedFeatures: nextList }));
                      }}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                        isSupported
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                      }`}
                      title={isSupported ? 'Klik untuk nonaktifkan jika alat tidak mendukung fitur ini' : 'Klik untuk aktifkan fitur ini'}
                    >
                      {isSupported ? '✓ ' : '✕ '}
                      {cap.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[9.5px] text-slate-500 leading-snug">
                Fitur yang dinonaktifkan akan tampil abu-abu (tidak bisa diklik) di menu kontrol.
              </p>
            </div>
          )}

          {/* Connection Test Result Banner */}
          {testResult && (
            <div
              className={`p-2 rounded-lg text-[10.5px] font-medium border ${
                testResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="font-bold flex items-center justify-between">
                <span>{testResult.ok ? '✅ Koneksi Berhasil' : '❌ Koneksi Gagal'}</span>
                {testResult.latencyMs !== undefined && (
                  <span className="font-mono text-[10px]">{testResult.latencyMs}ms</span>
                )}
              </div>
              <p className="mt-0.5 leading-snug">{testResult.message}</p>
            </div>
          )}

          {/* Action Buttons: Tes Koneksi & Simpan Integrasi */}
          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              disabled={isTestingConnection}
              onClick={async () => {
                setIsTestingConnection(true);
                setTestResult(null);
                try {
                  const res = await deviceApi.testConnection(device.id, {
                    providerType,
                    providerConfig: { ...providerConfig, controlMode },
                  });
                  setTestResult({
                    ok: res.ok,
                    message: res.message,
                    latencyMs: res.latencyMs,
                  });
                } catch (err: any) {
                  setTestResult({
                    ok: false,
                    message: err?.message || 'Gagal menjalankan tes koneksi.',
                  });
                } finally {
                  setIsTestingConnection(false);
                }
              }}
              className="flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-white hover:bg-purple-100 text-purple-800 border border-purple-300 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isTestingConnection ? 'Menguji...' : 'Tes Koneksi'}
            </button>

            <button
              type="button"
              disabled={isSavingProvider}
              onClick={async () => {
                setIsSavingProvider(true);
                try {
                  await onUpdateDevice(device.id, {
                    providerType,
                    providerConfig: { ...providerConfig, controlMode },
                  });
                  setTestResult({
                    ok: true,
                    message: 'Konfigurasi provider disimpan & status perangkat langsung disinkronkan.',
                  });
                } catch (err: any) {
                  setTestResult({
                    ok: false,
                    message: err?.message || 'Gagal menyimpan konfigurasi provider.',
                  });
                } finally {
                  setIsSavingProvider(false);
                }
              }}
              className="flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSavingProvider ? 'Menyimpan...' : 'Simpan Integrasi'}
            </button>
          </div>
        </div>
        )}

        {/* TAB 2: KONTROL & FITUR */}
        {activeTab === 'controls' && (
          <div className="space-y-3">
            {isVisualDevice && (
              <LiveVideoStreamPlayer
                device={{
                  ...device,
                  configuration: config,
                  providerConfig,
                  status,
                }}
                compact
                onControlDevice={onControlDevice}
              />
            )}
            {capabilities.length > 0 ? (
          <div className="space-y-3 p-3.5 rounded-2xl bg-purple-50/40 border border-purple-200/80">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-purple-950">
                <Sliders className="w-3.5 h-3.5 text-purple-700" />
                <span>Konfigurasi & Kemampuan</span>
              </div>
              {isSensor ? (
                <span className="text-[9px] font-bold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full border border-amber-200 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live Sensor
                </span>
              ) : (
                <span className="text-[9px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
                  {controlMode === 'POWER_PROXY' ? 'Smart Plug (ON/OFF)' : 'Dapat Dikontrol'}
                </span>
              )}
            </div>

            {controlMode === 'POWER_PROXY' && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10.5px] font-medium">
                🔌 Mode <strong>Smart Plug Proxy</strong> aktif: hanya kontrol daya ON/OFF yang ditampilkan.
              </div>
            )}

            <div className="space-y-3 pt-1">
              {capabilities.map((cap) => {
                const val = config[cap.property] ?? cap.defaultValue;
                const supportedList: string[] | undefined = providerConfig.supportedFeatures;
                const isUnsupported =
                  (controlMode === 'POWER_PROXY' && cap.controllable && cap.property !== 'power') ||
                  (Array.isArray(supportedList) && !supportedList.includes(cap.property));

                const wrapUnsupported = (node: React.ReactNode) => {
                  if (!isUnsupported) return node;
                  return (
                    <div key={cap.property} className="relative opacity-45 grayscale pointer-events-none select-none">
                      {node}
                      <span className="absolute top-1.5 right-2 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                        Tidak Didukung
                      </span>
                    </div>
                  );
                };

                // 1. Read-Only Sensor Property
                if (!cap.controllable) {
                  return wrapUnsupported(
                    <div
                      key={cap.property}
                      className="p-2.5 rounded-xl bg-white border border-purple-200/60 flex items-center justify-between shadow-2xs"
                    >
                      <div>
                        <span className="text-[11px] font-bold text-slate-700 block">
                          {cap.label}
                        </span>
                        {cap.description && (
                          <span className="text-[10px] text-slate-400 block line-clamp-1">
                            {cap.description}
                          </span>
                        )}
                      </div>
                      <div className="text-right flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" title="Telemetry Live" />
                        <span className="text-sm font-extrabold text-purple-950 font-mono transition-all">
                          {val}
                        </span>
                        {cap.unit && (
                          <span className="text-xs font-semibold text-purple-700">
                            {cap.unit}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                }

                // 2. Controllable: Boolean (Power, AutoLock, etc.)
                if (cap.type === 'boolean') {
                  const isChecked = Boolean(val);
                  return wrapUnsupported(
                    <div
                      key={cap.property}
                      className="p-2.5 rounded-xl bg-white border border-purple-200/60 flex items-center justify-between shadow-2xs"
                    >
                      <div>
                        <span className="text-[11px] font-bold text-slate-800 block">
                          {cap.label}
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          {isChecked ? 'Status: Aktif / Menyala' : 'Status: Non-aktif / Mati'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUpdateConfigProperty(cap.property, !isChecked)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs ${
                          isChecked
                            ? catalogItem?.category === 'LIGHTING'
                              ? 'bg-amber-500 hover:bg-amber-600 text-white'
                              : catalogItem?.category === 'CLIMATE'
                              ? 'bg-cyan-500 hover:bg-cyan-600 text-white'
                              : 'bg-emerald-500 hover:bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{isChecked ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                  );
                }

                // 3. Controllable: Number Range (Brightness, Target Temp, Color Temp)
                if (cap.type === 'number') {
                  const numVal = Number(val ?? cap.defaultValue);
                  return wrapUnsupported(
                    <div
                      key={cap.property}
                      className="p-2.5 rounded-xl bg-white border border-purple-200/60 space-y-1.5 shadow-2xs"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">{cap.label}</span>
                        <span className="font-mono font-extrabold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200">
                          {numVal} {cap.unit || ''}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={cap.min ?? 0}
                        max={cap.max ?? 100}
                        step={cap.step ?? 1}
                        value={numVal}
                        onChange={(e) =>
                          handleUpdateConfigProperty(cap.property, Number(e.target.value))
                        }
                        className="w-full accent-purple-600 cursor-pointer"
                      />
                      <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                        <span>
                          Min: {cap.min}
                          {cap.unit}
                        </span>
                        <span>
                          Max: {cap.max}
                          {cap.unit}
                        </span>
                      </div>
                    </div>
                  );
                }

                // 4. Controllable: Enum Options (AC Mode, Fan Speed, Lock State)
                if (cap.type === 'enum' && cap.options) {
                  return wrapUnsupported(
                    <div
                      key={cap.property}
                      className="p-2.5 rounded-xl bg-white border border-purple-200/60 space-y-1.5 shadow-2xs"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">{cap.label}</span>
                        <span className="font-mono font-bold text-purple-700 text-[11px]">
                          {val}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                        {cap.options.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => handleUpdateConfigProperty(cap.property, opt)}
                            className={`py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                              val === opt
                                ? 'bg-purple-600 text-white shadow-xs'
                                : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                }

                return null;
              })}
            </div>
          </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
              Perangkat ini belum memiliki parameter kontrol khusus.
            </div>
          )}
          </div>
        )}

        {/* TAB 1 CONTINUATION: LOKASI & KOORDINAT */}
        {activeTab === 'general' && (
          <>
        {/* Location / Room Name (Clean manual input) */}
        <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#181829]">
            <MapPin className="w-3.5 h-3.5 text-purple-600" />
            <span>Lokasi / Ruangan (Opsional)</span>
          </div>

          <p className="text-[11px] text-[#71758E]">
            Tulis nama ruangan tempat perangkat berada untuk memudahkan identifikasi.
          </p>

          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-600">Nama Ruangan / Area</label>
            <input
              type="text"
              value={manualRoomName}
              onChange={(e) => setManualRoomName(e.target.value)}
              onBlur={() => handleSave({ manualRoomName })}
              placeholder="cth. Ruang Keluarga, Kamar Utama, Teras"
              className="w-full px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-purple-500 transition-colors font-medium"
            />
          </div>
        </div>

        {/* Position & Relative Coordinates */}
        <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-bold text-[#181829]">
            <div className="flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-purple-600" />
              <span>Koordinat Posisi</span>
            </div>
            <span className="text-[10px] text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded font-mono font-bold">
              Scale-Invariant
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2 rounded-lg bg-white border border-slate-200">
              <span className="text-[10px] text-slate-400 font-mono">World X / Y</span>
              <div className="font-mono font-bold text-[#181829] mt-0.5">
                {Math.round(device.x)}px, {Math.round(device.y)}px
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white border border-slate-200">
              <span className="text-[10px] text-purple-600 font-mono">Relatif Norm</span>
              <div className="font-mono font-bold text-purple-800 mt-0.5">
                {(device.normalizedX * 100).toFixed(1)}%, {(device.normalizedY * 100).toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
          </>
        )}
      </div>

      {/* Sticky Footer: Delete Device */}
      <div className="p-3 border-t border-slate-100 bg-slate-50/60 shrink-0">
        <Button
          variant="danger"
          size="sm"
          className="w-full text-xs gap-1.5"
          onClick={() => {
            if (window.confirm(`Hapus perangkat '${device.name}' dari denah?`)) {
              onDeleteDevice(device.id);
            }
          }}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Hapus Perangkat dari Denah</span>
        </Button>
      </div>
    </div>
  );
};
