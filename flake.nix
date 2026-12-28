{
  description = "Plugins for Pi Roam";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      inherit (nixpkgs) lib;

      # Biome's static build, at the version package.json pins: npm's glibc binary doesn't run on NixOS.
      biomeVersion = "2.3.5";
      biomeBuilds = {
        x86_64-linux = {
          arch = "x64";
          hash = "sha256-xyV2sYS3koOY2VhGOw4vclWuqkFAXif2/diUlppypac=";
        };
        aarch64-linux = {
          arch = "arm64";
          hash = "sha256-CYjOOD3tw60TrFjb4SRClEEOTeiwcii5z0ALs4VloLY=";
        };
      };

      forAllSystems = lib.genAttrs [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          build = biomeBuilds.${system} or null;
          biome = pkgs.fetchurl {
            url = "https://github.com/biomejs/biome/releases/download/%40biomejs%2Fbiome%40${biomeVersion}/biome-linux-${build.arch}-musl";
            inherit (build) hash;
            executable = true;
          };
        in
        {
          default = pkgs.mkShell (
            {
              packages = [
                pkgs.nodejs_26
                pkgs.jujutsu
                pkgs.git
                # What CI checks the workflows with.
                pkgs.actionlint
                pkgs.shellcheck
                pkgs.zizmor
              ];
            }
            // lib.optionalAttrs (build != null) { BIOME_BINARY = biome; }
          );
        }
      );
    };
}
