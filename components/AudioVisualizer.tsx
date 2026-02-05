
import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  isActive: boolean;
  type: 'input' | 'output';
}

const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ isActive, type }) => {
  const bars = Array.from({ length: 8 });

  return (
    <div className="flex items-center gap-1 h-6">
      {bars.map((_, i) => (
        <div
          key={i}
          className={`w-1 rounded-full transition-all duration-300 ${
            type === 'input' ? 'bg-blue-400' : 'bg-green-400'
          }`}
          style={{
            height: isActive ? `${Math.random() * 100 + 20}%` : '4px',
            animation: isActive ? `wave 1s infinite ${i * 0.1}s ease-in-out` : 'none'
          }}
        />
      ))}
      <style>{`
        @keyframes wave {
          0%, 100% { height: 20%; }
          50% { height: 100%; }
        }
      `}</style>
    </div>
  );
};

export default AudioVisualizer;
