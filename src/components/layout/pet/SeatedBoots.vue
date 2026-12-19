<template>
  <!-- Belt, folded coat, lap and two offset knees. Card edge crosses row 42. -->
  <svg viewBox="0 0 37 56" class="boots" shape-rendering="crispEdges" aria-hidden="true">
    <path fill="#12121b" opacity=".24" d="M6 42H30V43H28V44H9V43H6Z" />
    <!-- The outside folds tuck under the wrists, ending above the dangling shins. -->
    <path
      fill="#110f14"
      d="M9 38H14V43H13V45H11V46H8V45H7V41H8V39H9ZM23 38H28V39H29V41H30V45H28V46H25V45H23Z"
    />
    <path
      fill="#77747a"
      d="M9 39H13V43H12V44H11V45H9V44H8V41H9ZM24 39H28V41H29V44H28V45H26V44H24Z"
    />
    <path fill="#c8c5c2" d="M9 40H12V42H10V44H8V42H9ZM25 40H28V42H29V44H27V43H26V42H25Z" />
    <path fill="#ede5dd" d="M10 40H12V41H10V43H9V41H10ZM26 40H27V41H28V43H27V42H26Z" />
    <path fill="#272028" d="M8 40H11V41H8ZM26 40H29V41H26Z" />
    <path fill="#f4dacf" d="M9 41H11V42H9ZM26 41H28V42H26Z" />
    <path fill="#110f14" d="M13 37H24V39H25V41H26V44H24V45H12V44H11V40H12V39H13Z" />
    <path fill="#242124" d="M14 37H23V38H24V40H25V42H12V40H13V39H14Z" />
    <path fill="#393539" d="M14 38H17V39H14V40H13V39H14ZM19 38H22V39H20V40H19Z" />
    <path fill="#17151a" d="M17 37H18V39H17V41H16V39H17ZM22 38H23V39H24V41H23V40H22Z" />
    <g v-for="(x, i) in [12, 19]" :key="x" :transform="'translate(' + x + ',' + (40 + i) + ')'">
      <g class="shin" :class="{ right: i }">
        <path fill="#100e14" d="M0 1H5V11H0Z" />
        <path fill="#342d3b" d="M1 2H4V7H1Z" />
        <path fill="#544558" d="M1 3H2V6H1Z" />
        <path fill="#312d37" d="M1 7H4V10H1Z" />
        <path fill="#bcb5ac" d="M1 8H4V9H1Z" />
        <path fill="#706a73" d="M1 9H4V10H1Z" />
      </g>
    </g>
    <g v-for="(x, i) in [11, 18]" :key="x" :transform="'translate(' + x + ',' + (39 + i) + ')'">
      <path fill="#100e14" d="M1 0H6V1H7V4H6V5H1V4H0V1H1Z" />
      <path fill="#302a36" d="M1 1H6V4H1Z" />
      <path fill="#54445f" d="M2 1H5V2H6V3H1V2H2Z" />
      <path fill="#886fa1" d="M2 2H4V3H2Z" />
    </g>
  </svg>
</template>
<style scoped>
.boots {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  transform-origin: 50% 67%;
}
.shin {
  transform-origin: 2.5px 1px;
  animation: swing 2.1s ease-in-out infinite alternate;
}
.right {
  animation-direction: alternate-reverse;
}
@keyframes swing {
  from {
    transform: scaleY(0.95);
  }
  to {
    transform: scaleY(1);
  }
}
@media (prefers-reduced-motion: reduce) {
  .shin {
    animation: none;
  }
}
</style>
