import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

export const LuxuryCanvas3D: React.FC = () => {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // Scene setup
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, mount.clientWidth / mount.clientHeight, 0.1, 1000);
    camera.position.z = 25;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    mount.appendChild(renderer.domElement);

    // Create luxury floating architectural geometric structures / particles
    const particlesCount = 80;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particlesCount * 3);

    for (let i = 0; i < particlesCount * 3; i += 3) {
      positions[i] = (Math.random() - 0.5) * 50;
      positions[i + 1] = (Math.random() - 0.5) * 50;
      positions[i + 2] = (Math.random() - 0.5) * 50;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    // Gold / Blue luxury material
    const material = new THREE.PointsMaterial({
      size: 0.35,
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
    });

    const particles = new THREE.Points(geometry, material);
    scene.add(particles);

    // Floating architectural wireframe cubes (representing buildings)
    const cubesGroup = new THREE.Group();
    const cubeGeo = new THREE.BoxGeometry(2, 4, 2);
    
    for (let i = 0; i < 15; i++) {
      const edges = new THREE.EdgesGeometry(cubeGeo);
      const lineMat = new THREE.LineBasicMaterial({ color: i % 2 === 0 ? 0x3b82f6 : 0xef4444, transparent: true, opacity: 0.35 });
      const wireCube = new THREE.LineSegments(edges, lineMat);

      wireCube.position.set(
        (Math.random() - 0.5) * 35,
        (Math.random() - 0.5) * 20 - 5,
        (Math.random() - 0.5) * 25
      );
      wireCube.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      cubesGroup.add(wireCube);
    }
    scene.add(cubesGroup);

    // Mouse movement interaction
    let mouseX = 0;
    let mouseY = 0;

    const handleMouseMove = (event: MouseEvent) => {
      mouseX = (event.clientX / window.innerWidth) - 0.5;
      mouseY = (event.clientY / window.innerHeight) - 0.5;
    };
    window.addEventListener('mousemove', handleMouseMove);

    // Animation Loop (pausa cuando la pestaña no está visible o el usuario
    // prefiere menos movimiento, para que la página no se congele)
    let animationFrameId: number;
    const clock = new THREE.Clock();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const animate = () => {
      if (document.hidden || reduceMotion) return;
      const elapsedTime = clock.getElapsedTime();

      particles.rotation.y = elapsedTime * 0.03 + mouseX * 0.5;
      particles.rotation.x = elapsedTime * 0.02 + mouseY * 0.5;

      cubesGroup.rotation.y = elapsedTime * 0.05;
      cubesGroup.rotation.z = Math.sin(elapsedTime * 0.1) * 0.1;

      renderer.render(scene, camera);
      animationFrameId = requestAnimationFrame(animate);
    };

    const handleVisibility = () => {
      if (document.hidden || reduceMotion) return;
      cancelAnimationFrame(animationFrameId);
      animationFrameId = requestAnimationFrame(animate);
    };
    document.addEventListener('visibilitychange', handleVisibility);

    if (!reduceMotion) {
      animationFrameId = requestAnimationFrame(animate);
    }

    // Resize handler
    const handleResize = () => {
      if (!mount) return;
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      cancelAnimationFrame(animationFrameId);
      if (mount && renderer.domElement) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="absolute inset-0 pointer-events-none z-0 overflow-hidden opacity-70" />;
};
