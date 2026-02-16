
import React, { useEffect, useRef, useState } from 'react';

interface AudioVisualizerProps {
  isActive: boolean;
  type: 'input' | 'output';
}

const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ isActive, type }) => {
  const bars = Array.from({ length: 8 });
  const [barHeights, setBarHeights] = useState<number[]>(bars.map(() => 4));

  useEffect(() => {
    if (!isActive) {
      setBarHeights(bars.map(() => 4));
      return;
    }

    // Animate bars with random heights for live effect
    const interval = setInterval(() => {
      setBarHeights(bars.map(() => Math.random() * 80 + 20));
    }, 150); // Update every 150ms for smooth animation

    return () => clearInterval(interval);
  }, [isActive]);

  return (
    <div className="flex items-center gap-1 h-6">
      {bars.map((_, i) => (
        <div
          key={i}
          className={`w-1 rounded-full transition-all duration-150 ease-out ${type === 'input' ? 'bg-blue-400' : 'bg-green-400'
            }`}
          style={{
            height: isActive ? `${barHeights[i]}%` : '4px',
          }}
        />
      ))}
    </div>
  );
};

export default AudioVisualizer;
